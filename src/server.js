require('dotenv').config();
const path = require('path');
const express = require('express');
const { db } = require('./db');
const orderService = require('./services/orderService');
const movementService = require('./services/movementService');
const locationService = require('./services/locationService');
const productService = require('./services/productService');
const { getSupplierRanking } = require('./queries/supplierRanking');
const { getProductStockRanking } = require('./queries/productStockRanking');
const { getStockList } = require('./queries/stock');
const { getMovementList } = require('./queries/movements');
const { containsPattern } = require('./queries/likePattern');
const { validateProduct } = require('./validators/productValidator');
const { validateSupplier, validateSupplierVersion } = require('./validators/supplierValidator');
const { validateOrderForm, validateOrderItemInput } = require('./validators/orderValidator');
const { MAX_INTEGER } = require('./constants');

const app = express();
const isValidDatabaseId = (id) => /^[1-9]\d*$/.test(id) && Number(id) <= MAX_INTEGER;
const rollbackQuietly = async (trx) => {
  if (!trx) return;
  try { await trx.rollback(); } catch (err) { console.error(err); }
};
const supplierErrors = { '23505': 'Постачальник з таким email вже існує', '23514': 'Телефон має починатися з +' };
const orderItemErrors = {
  '22001': 'Одне із значень задовге.',
  '22003': 'Значення поза допустимим діапазоном.',
  '22007': 'Некоректний формат дати.',
  '22008': 'Некоректний формат дати.',
  '22P02': 'Некоректний формат даних.',
  '23503': 'Товар або комірка не існує.',
  '23505': 'Цей товар вже є в накладній',
  '23514': 'Перевірте кількість, ціну та дату позиції.',
};
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// Простий список сторінок: кожна таблиця читається через Knex (SQL builder)
const lists = {
  products: {
    title: 'Товари',
    editBase: '/products',
    fetch: (q = '') => {
      const query = db('product')
        .select('product_id', 'sku_code', 'name', 'unit', 'min_stock_level')
        .whereNull('deleted_at')
        .orderBy('sku_code');
      if (q) query.where((b) => b.where('name', 'ilike', containsPattern(q)).orWhere('sku_code', 'ilike', containsPattern(q)));
      return query;
    },
    columns: [
      { key: 'product_id', label: 'ID' },
      { key: 'sku_code', label: 'Артикул' },
      { key: 'name', label: 'Назва' },
      { key: 'unit', label: 'Од. виміру' },
      { key: 'min_stock_level', label: 'Мін. залишок' },
    ],
    action: { href: '/products/new', label: '+ Додати товар' },
  },
  suppliers: {
    title: 'Постачальники',
    editBase: '/suppliers',
    action: { href: '/suppliers/new', label: '+ Новий постачальник' },
    fetch: (q = '') => {
      const query = db('supplier')
        .select('supplier_id', 'company_name', 'contact_person', 'phone', 'email')
        .whereNull('deleted_at')
        .orderBy('company_name');
      if (q) query.where((b) => b.where('company_name', 'ilike', containsPattern(q)).orWhere('email', 'ilike', containsPattern(q)));
      return query;
    },
    columns: [
      { key: 'supplier_id', label: 'ID' },
      { key: 'company_name', label: 'Компанія' },
      { key: 'contact_person', label: 'Контакт' },
      { key: 'phone', label: 'Телефон' },
      { key: 'email', label: 'Email' },
    ],
  },
  locations: {
    title: 'Комірки складу',
    editBase: '/locations',
    action: { href: '/locations/new', label: '+ Нова комірка' },
    fetch: (q = '') => {
      const query = db('warehouse_location')
        .select('location_id', 'location_code', 'zone', 'shelf_number', 'cell_number', 'max_capacity')
        .orderBy('location_code');
      if (q) query.where((b) => b.where('location_code', 'ilike', containsPattern(q)).orWhere('zone', 'ilike', containsPattern(q)));
      return query;
    },
    columns: [
      { key: 'location_id', label: 'ID' },
      { key: 'location_code', label: 'Код' },
      { key: 'zone', label: 'Зона' },
      { key: 'shelf_number', label: 'Стелаж' },
      { key: 'cell_number', label: 'Комірка' },
      { key: 'max_capacity', label: 'Місткість' },
    ],
  },
  orders: {
    title: 'Накладні постачання',
    action: { href: '/orders/new', label: 'Нова накладна' },
    extraAction: { href: '/orders/new-with-items', label: 'Накладна з позиціями' },
    viewBase: '/orders',
    viewKey: 'order_id',
    fetch: (q = '') => {
      const query = db('supply_order as o')
        .join('supplier as s', 's.supplier_id', 'o.supplier_id')
        .select('o.order_id', 'o.order_number', 's.company_name as supplier', 'o.supply_date', 'o.total_cost', 'o.status')
        .orderBy('o.order_id');
      if (q) query.where((b) => b.where('o.order_number', 'ilike', containsPattern(q)).orWhere('s.company_name', 'ilike', containsPattern(q)));
      return query;
    },
    columns: [
      { key: 'order_number', label: 'Номер' },
      { key: 'supplier', label: 'Постачальник' },
      { key: 'supply_date', label: 'Дата' },
      { key: 'total_cost', label: 'Сума' },
      { key: 'status', label: 'Статус' },
    ],
  },
  stock: {
    title: 'Залишки по комірках',
    fetch: (q = '') => getStockList(db, q),
    columns: [
      { key: 'sku_code', label: 'Артикул' },
      { key: 'name', label: 'Товар' },
      { key: 'location_code', label: 'Комірка' },
      { key: 'quantity', label: 'Кількість' },
    ],
  },
  movements: {
    title: 'Журнал переміщень і списань',
    typeFilter: [
      { value: 'transfer', label: 'Переміщення' },
      { value: 'write_off', label: 'Списання' },
    ],
    fetch: (q = '', movementType = '') => getMovementList(db, q, movementType),
    columns: [
      { key: 'movement_id', label: 'ID' },
      { key: 'movement_type', label: 'Тип' },
      { key: 'sku_code', label: 'Артикул' },
      { key: 'from_loc', label: 'Звідки' },
      { key: 'to_loc', label: 'Куди' },
      { key: 'quantity', label: 'Кількість' },
      { key: 'reason', label: 'Причина' },
      { key: 'movement_date', label: 'Дата' },
      { key: 'created_by', label: 'Автор' },
    ],
  },
};

app.get('/', async (req, res, next) => {
  try {
    const [p, s, o, m] = await Promise.all([
      db('product').count('* as cnt').whereNull('deleted_at').first(),
      db('inventory_stock').sum('quantity as total').first(),
      db('supply_order').count('* as cnt').first(),
      db('inventory_movement').count('* as cnt').first(),
    ]);
    res.render('index', {
      productsCnt: Number(p.cnt),
      stockTotal: Number(s.total || 0),
      ordersCnt: Number(o.cnt),
      movementsCnt: Number(m.cnt),
    });
  } catch (err) { next(err); }
});

app.get('/:name(products|suppliers|locations|orders|stock|movements)', async (req, res, next) => {
  try {
    const cfg = lists[req.params.name];
    const rawQ = req.query.q;
    if (rawQ !== undefined && typeof rawQ !== 'string') {
      return res.status(400).send('Параметр пошуку має містити одне значення.');
    }
    const q = (rawQ || '').trim();
    const movementType = req.query.type || '';
    if (cfg.typeFilter && movementType && !cfg.typeFilter.some((option) => option.value === movementType)) {
      return res.status(400).send('Некоректний тип руху.');
    }
    const requestedPage = parseInt(req.query.page, 10) || 1;
    if (requestedPage > MAX_INTEGER) return res.status(400).send('Некоректний номер сторінки.');
    const page = Math.max(1, requestedPage);
    const pageSize = 12;
    const base = cfg.fetch(q, movementType);
    const total = Number((await base.clone().clearSelect().clearOrder().count('* as count').first()).count);
    const rows = await base.limit(pageSize).offset((page - 1) * pageSize);
    res.render('table', { action: cfg.action || null, ...cfg, rows, q, movementType, page, pageSize, total });
  } catch (err) { next(err); }
});

// Форма додавання товару
app.get('/products/new', (req, res) => {
  res.render('product_form', { error: null, values: {} });
});

app.post('/products', async (req, res, next) => {
  try {
    await db('product').insert(validateProduct(req.body));
    res.redirect('/products');
  } catch (err) {
    const messages = { '23505': 'Товар з таким артикулом уже існує', '23514': 'Мінімальний залишок має бути >= 0' };
    const error = err.status ? err.message : messages[err.code];
    if (!error) return next(err);
    res.status(err.status || 400).render('product_form', { error, values: req.body || {} });
  }
});

// CRUD: постачальники
app.get('/suppliers/new', (req, res) => {
  res.render('supplier_form', { error: null, values: {} });
});

app.post('/suppliers', async (req, res, next) => {
  try {
    await db('supplier').insert(validateSupplier(req.body));
    res.redirect('/suppliers');
  } catch (err) {
    const error = err.status ? err.message : supplierErrors[err.code];
    if (!error) return next(err);
    res.status(err.status || 400).render('supplier_form', { error, values: req.body });
  }
});

app.get('/suppliers/:id/edit', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено');
  try {
    const row = await db('supplier').where({ supplier_id: req.params.id }).first();
    if (!row) return res.status(404).send('Не знайдено');
    res.render('supplier_form', { error: null, values: row });
  } catch (err) { next(err); }
});

app.post('/suppliers/:id', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено');
  try {
    const values = validateSupplier(req.body);
    const version = validateSupplierVersion(req.body.version);
    const affected = await db('supplier')
      .where({ supplier_id: req.params.id, version })
      .update({ ...values, version: db.raw('version + 1') });
    if (affected === 0) {
      return res.status(409).send('Конфлікт оновлення: запис змінено іншим користувачем (оптимістичне блокування). <a href="/suppliers">Назад</a>');
    }
    res.redirect('/suppliers');
  } catch (err) {
    const error = err.status ? err.message : supplierErrors[err.code];
    if (!error) return next(err);
    res.status(err.status || 400).render('supplier_form', { error, values: { ...req.body, supplier_id: req.params.id } });
  }
});

app.post('/suppliers/:id/delete', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено');
  try {
    await db('supplier').where({ supplier_id: req.params.id }).del();
    res.redirect('/suppliers');
  } catch (err) {
    if (err.code === '23503') return res.status(400).send('Неможливо видалити: є пов\'язані накладні. <a href="/suppliers">Назад</a>');
    next(err);
  }
});

app.post('/suppliers/:id/soft-delete', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено');
  try {
    const affected = await db('supplier').where({ supplier_id: req.params.id }).whereNull('deleted_at').update({ deleted_at: db.fn.now() });
    if (affected === 0) {
      return res.status(409).send('Постачальника не знайдено або вже деактивовано. <a href="/suppliers">Назад</a>');
    }
    res.redirect('/suppliers');
  } catch (err) { next(err); }
});

// CRUD: комірки складу
app.get('/locations/new', (req, res) => {
  res.render('location_form', { error: null, values: {} });
});

app.post('/locations', async (req, res, next) => {
  try {
    await locationService.createLocation(req.body);
    res.redirect('/locations');
  } catch (err) {
    if (!err.status) return next(err);
    res.status(err.status).render('location_form', { error: err.message, values: req.body || {} });
  }
});

app.get('/locations/:id/edit', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено');
  try {
    const row = await db('warehouse_location').where({ location_id: req.params.id }).first();
    if (!row) return res.status(404).send('Не знайдено');
    res.render('location_form', { error: null, values: row });
  } catch (err) { next(err); }
});

app.post('/locations/:id', async (req, res, next) => {
  try {
    await locationService.updateLocation(req.params.id, req.body);
    res.redirect('/locations');
  } catch (err) {
    if (!err.status) return next(err);
    res.status(err.status).render('location_form', { error: err.message, values: { ...req.body, location_id: req.params.id } });
  }
});

app.post('/locations/:id/delete', async (req, res, next) => {
  try {
    await locationService.deleteLocation(req.params.id);
    res.redirect('/locations');
  } catch (err) {
    if (!err.status) return next(err);
    res.status(err.status).send(`${err.message} <a href="/locations">Назад</a>`);
  }
});

// Редагування / видалення товарів
app.post('/products/:id', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено');
  try {
    const existing = await db('product').where({ product_id: req.params.id }).first('product_id');
    if (!existing) return res.status(404).send('Не знайдено');
    const affected = await db('product').where({ product_id: req.params.id }).update(validateProduct(req.body));
    if (affected === 0) return res.status(404).send('Не знайдено');
    res.redirect('/products');
  } catch (err) {
    const messages = { '23505': 'Товар з таким артикулом вже існує', '23514': 'Мінімальний залишок має бути >= 0' };
    const error = err.status ? err.message : messages[err.code];
    if (!error) return next(err);
    res.status(err.status || 400).render('product_form', { error, values: { ...(req.body || {}), product_id: req.params.id } });
  }
});

app.post('/products/:id/delete', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено');
  try {
    await db('product').where({ product_id: req.params.id }).del();
    res.redirect('/products');
  } catch (err) {
    if (err.code === '23503') return res.status(400).send('Неможливо видалити: є пов\'язані позиції/залишки/рухи. <a href="/products">Назад</a>');
    next(err);
  }
});

app.post('/products/:id/soft-delete', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено');
  try {
    await productService.softDeleteProduct(req.params.id);
    res.redirect('/products');
  } catch (err) {
    if (!err.status) return next(err);
    res.status(err.status).send(`${err.message} <a href="/products">Назад</a>`);
  }
});

app.get('/products/:id/edit', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено');
  try {
    const row = await db('product').where({ product_id: req.params.id }).first();
    if (!row) return res.status(404).send('Не знайдено');
    res.render('product_form', { error: null, values: row });
  } catch (err) { next(err); }
});

// Накладні постачання
app.get('/orders/new', async (req, res, next) => {
  try {
    const suppliers = await db('supplier').select('supplier_id', 'company_name').whereNull('deleted_at').orderBy('company_name');
    res.render('order_form', { error: null, values: {}, suppliers });
  } catch (err) { next(err); }
});

app.post('/orders', async (req, res, next) => {
  try {
    const order = validateOrderForm(req.body);
    await db.transaction(async (trx) => {
      const supplier = await trx('supplier').where({ supplier_id: order.supplier_id }).whereNull('deleted_at').forShare().first();
      if (!supplier) throw Object.assign(new Error('Постачальник не існує або деактивований.'), { status: 400 });
      await trx('supply_order').insert({
        order_number: order.order_number,
        supplier_id: supplier.supplier_id,
        supply_date: order.supply_date,
        total_cost: 0,
        status: 'draft',
      });
    });
    res.redirect('/orders');
  } catch (err) {
    const knownError = err.code === '23505' ? 'Накладна з таким номером вже існує' : err.status ? err.message : null;
    if (!knownError && err.code !== '23503') return next(err);
    try {
      const suppliers = await db('supplier').select('supplier_id', 'company_name').whereNull('deleted_at').orderBy('company_name');
      res.status(400).render('order_form', { error: knownError || 'Не вдалося створити накладну.', values: req.body, suppliers });
    } catch (renderErr) { next(renderErr); }
  }
});

const withItemsFields = ['product_id', 'location_id', 'quantity', 'unit_price', 'batch_number', 'expiry_date'];
const withItemsRequiredFields = ['product_id', 'location_id', 'quantity', 'unit_price', 'batch_number'];
const readWithItemsRows = (body) => {
  const columns = withItemsFields.map((field) => [].concat(body[field] ?? []));
  const count = Math.max(3, ...columns.map((column) => column.length));
  return Array.from({ length: count }, (_, i) => Object.fromEntries(withItemsFields.map((field, j) => [field, columns[j][i] ?? ''])));
};
const isBlankWithItemsRow = (row) => withItemsFields.every((field) => !row[field].trim());
const loadWithItemsOptions = async () => {
  const [suppliers, products, locations] = await Promise.all([
    db('supplier').select('supplier_id', 'company_name').whereNull('deleted_at').orderBy('company_name'),
    db('product').select('product_id', 'sku_code', 'name').whereNull('deleted_at').orderBy('sku_code'),
    db('warehouse_location').select('location_id', 'location_code').orderBy('location_code'),
  ]);
  return { suppliers, products, locations };
};
const renderWithItemsForm = async (res, status, error, body, rows) => {
  res.status(status).render('order_with_items_form', {
    error,
    values: { order_number: body.order_number || '', supplier_id: body.supplier_id || '' },
    rows,
    ...(await loadWithItemsOptions()),
  });
};

app.get('/orders/new-with-items', async (req, res, next) => {
  try {
    await renderWithItemsForm(res, 200, null, {}, readWithItemsRows({}));
  } catch (err) { next(err); }
});

app.post('/orders/new-with-items', async (req, res, next) => {
  const body = req.body || {};
  const rows = readWithItemsRows(body);
  const filled = rows.map((row, index) => ({ row, number: index + 1 })).filter(({ row }) => !isBlankWithItemsRow(row));
  try {
    const incomplete = filled.find(({ row }) => withItemsRequiredFields.some((field) => !row[field].trim()));
    if (incomplete) {
      return await renderWithItemsForm(res, 400, `Позиція ${incomplete.number}: заповніть товар, комірку, кількість, ціну та партію або залиште рядок порожнім.`, body, rows);
    }
    const order = await orderService.createOrderWithItems({
      order_number: body.order_number,
      supplier_id: body.supplier_id,
      items: filled.map(({ row }) => ({
        product_id: row.product_id,
        location_id: row.location_id,
        quantity: row.quantity,
        unit_price: row.unit_price,
        batch_number: row.batch_number,
        expiry_date: row.expiry_date,
      })),
    });
    res.redirect('/orders/' + order.order_id);
  } catch (err) {
    if (!err.status) return next(err);
    const numbers = filled.map(({ number }) => number);
    const error = err.message.replace(/Позиція (\d+):/g, (_, n) => `Позиція ${numbers[n - 1]}:`);
    try { await renderWithItemsForm(res, err.status, error, body, rows); } catch (renderErr) { next(renderErr); }
  }
});

app.get('/orders/:id', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено. <a href="/orders">Назад</a>');
  try {
    const order = await db('supply_order as o')
      .join('supplier as s', 's.supplier_id', 'o.supplier_id')
      .select('o.order_id', 'o.order_number', 's.company_name as supplier', 'o.supply_date', 'o.total_cost', 'o.status')
      .where('o.order_id', req.params.id)
      .first();
    if (!order) return res.status(404).send('Не знайдено');
    const items = await db('supply_item as si')
      .join('product as p', 'p.product_id', 'si.product_id')
      .join('warehouse_location as l', 'l.location_id', 'si.location_id')
      .select('si.order_id', 'si.product_id', 'p.sku_code', 'p.name', 'l.location_code', 'si.quantity', 'si.unit_price', 'si.batch_number', 'si.expiry_date')
      .where('si.order_id', req.params.id)
      .orderBy('p.sku_code');
    res.render('order_detail', { order, items });
  } catch (err) { next(err); }
});

app.get('/orders/:id/items/new', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено. <a href="/orders">Назад</a>');
  try {
    const order = await db('supply_order').where({ order_id: req.params.id }).first('order_id');
    if (!order) return res.status(404).send('Не знайдено. <a href="/orders">Назад</a>');
    const products = await db('product').select('product_id', 'sku_code', 'name').whereNull('deleted_at').orderBy('sku_code');
    const locations = await db('warehouse_location').select('location_id', 'location_code').orderBy('location_code');
    res.render('order_item_form', { error: null, values: {}, order_id: req.params.id, products, locations });
  } catch (err) { next(err); }
});

app.post('/orders/:id/items', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено. <a href="/orders">Назад</a>');
  let trx;
  try {
    trx = await db.transaction();
    const item = validateOrderItemInput(req.body);
    const o = await trx('supply_order').where({ order_id: req.params.id }).select('status').forUpdate().first();
    if (!o) { await trx.rollback(); return res.status(404).send('Не знайдено. <a href="/orders">Назад</a>'); }
    if (o.status !== 'draft') { await trx.rollback(); return res.status(400).send('Додавати позиції можна лише до чернетки. <a href="/orders">Назад</a>'); }
    const product = await trx('product').where({ product_id: item.product_id }).whereNull('deleted_at').forShare().first();
    if (!product) { await trx.rollback(); return res.status(400).send('Товар не існує або деактивований. <a href="/orders">Назад</a>'); }
    await trx('supply_item').insert({ ...item, order_id: req.params.id });
    await trx('supply_order').where({ order_id: req.params.id }).update({
      total_cost: trx('supply_item').where('order_id', req.params.id).sum(db.raw('quantity * unit_price')),
    });
    await trx.commit();
    res.redirect('/orders/' + req.params.id);
  } catch (err) {
    await rollbackQuietly(trx);
    const error = err.status ? err.message : orderItemErrors[err.code];
    if (!error) return next(err);
    try {
      const products = await db('product').select('product_id', 'sku_code', 'name').whereNull('deleted_at').orderBy('sku_code');
      const locations = await db('warehouse_location').select('location_id', 'location_code').orderBy('location_code');
      res.status(err.status || 400).render('order_item_form', { error, values: req.body, order_id: req.params.id, products, locations });
    } catch (renderErr) { next(renderErr); }
  }
});

app.post('/orders/:id/receive', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено. <a href="/orders">Назад</a>');
  try {
    await orderService.receiveOrder(req.params.id);
    res.redirect('/orders/' + req.params.id);
  } catch (err) {
    if (!err.status) return next(err);
    res.status(err.status).send(`${err.message} <a href="/orders">Назад</a>`);
  }
});

app.post('/orders/:id/cancel', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено. <a href="/orders">Назад</a>');
  try {
    await orderService.cancelOrder(req.params.id);
    res.redirect('/orders/' + req.params.id);
  } catch (err) {
    if (!err.status) return next(err);
    res.status(err.status).send(`${err.message} <a href="/orders">Назад</a>`);
  }
});

app.post('/orders/:id/items/:productId/delete', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id) || !isValidDatabaseId(req.params.productId)) return res.status(404).send('Не знайдено. <a href="/orders">Назад</a>');
  let trx;
  try {
    trx = await db.transaction();
    const o = await trx('supply_order').where({ order_id: req.params.id }).select('status').forUpdate().first();
    if (!o) { await trx.rollback(); return res.status(404).send('Не знайдено. <a href="/orders">Назад</a>'); }
    if (o.status !== 'draft') { await trx.rollback(); return res.status(400).send('Видаляти позиції можна лише з чернетки. <a href="/orders">Назад</a>'); }
    await trx('supply_item').where({ order_id: req.params.id, product_id: req.params.productId }).del();
    await trx('supply_order').where({ order_id: req.params.id }).update({
      total_cost: trx.raw('COALESCE(?, 0)', [trx('supply_item').where('order_id', req.params.id).sum(db.raw('quantity * unit_price'))]),
    });
    await trx.commit();
    res.redirect('/orders/' + req.params.id);
  } catch (err) {
    await rollbackQuietly(trx);
    next(err);
  }
});

app.post('/orders/:id/delete', async (req, res, next) => {
  if (!isValidDatabaseId(req.params.id)) return res.status(404).send('Не знайдено. <a href="/orders">Назад</a>');
  let trx;
  try {
    trx = await db.transaction();
    const o = await trx('supply_order').where({ order_id: req.params.id }).select('status').forUpdate().first();
    if (!o) { await trx.rollback(); return res.status(404).send('Не знайдено. <a href="/orders">Назад</a>'); }
    if (o.status === 'received') { await trx.rollback(); return res.status(400).send('Неможливо видалити оприбутковану накладну (залишки вже змінено). <a href="/orders">Назад</a>'); }
    await trx('supply_item').where({ order_id: req.params.id }).del();
    await trx('supply_order').where({ order_id: req.params.id }).del();
    await trx.commit();
    res.redirect('/orders');
  } catch (err) {
    await rollbackQuietly(trx);
    next(err);
  }
});

// Створення накладної з позиціями в одній транзакції (complex creation)
app.post('/orders/with-items', async (req, res, next) => {
  try {
    const order = await orderService.createOrderWithItems(req.body);
    res.status(201).json(order);
  } catch (err) {
    if (!err.status) return next(err);
    res.status(err.status).json({ error: err.message });
  }
});

// Переміщення і списання
app.get('/movements/new', async (req, res, next) => {
  try {
    const products = await db('product').select('product_id', 'sku_code', 'name').whereNull('deleted_at').orderBy('sku_code');
    const locations = await db('warehouse_location').select('location_id', 'location_code').orderBy('location_code');
    res.render('movement_form', { error: null, values: {}, products, locations });
  } catch (err) { next(err); }
});

app.post('/movements', async (req, res, next) => {
  const isJson = req.is('application/json');
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  try {
    const { movement_type, product_id, from_location_id, to_location_id, quantity, reason, created_by } = body;
    const movement = await movementService.createMovement({ movement_type, product_id, from_location_id, to_location_id, quantity, reason, created_by });
    if (isJson) return res.status(201).json(movement);
    res.redirect('/movements');
  } catch (err) {
    if (isJson) {
      if (!err.status) return next(err);
      return res.status(err.status).json({ error: err.message });
    }
    try {
      const products = await db('product').select('product_id', 'sku_code', 'name').whereNull('deleted_at').orderBy('sku_code');
      const locations = await db('warehouse_location').select('location_id', 'location_code').orderBy('location_code');
      const error = err.code === '23514' ? 'Перевірте обмеження (різні комірки, наявність отримувача для transfer)' : err.status ? err.message : 'Не вдалося виконати операцію. Перевірте дані та спробуйте ще раз.';
      if (!err.status) console.error(err);
      res.status(err.status || 400).render('movement_form', { error, values: req.body, products, locations });
    } catch (renderErr) { next(renderErr); }
  }
});

// Звіти (OLAP) - використовуємо knex.raw для складних аналітичних запитів
app.get('/reports', async (req, res, next) => {
  try {
    const run = (sql) => db.raw(sql).then(r => ({ rows: r.rows }));
    const [
      totalProducts, totalStock, avgMinStock, capacityStats, ordersByStatus,
      stockByProduct, locationsByZone, movementsByTypeAuthor, avgPriceByProduct,
      locationsStockOver100, suppliersOver30000, productsInMultipleLocations,
      innerOrdersSuppliers, leftSuppliers, rightLocationsItems, fullProductsStockMovements, crossMissingPairs,
      shareByProduct, productsFromCancelled, productsNoMovements, productsBelowAvgStock, productsInMultipleWithAvg,
      receivedBySupplier, valueByLocation, movementsByFromLocation,
      lowStock,
    ] = await Promise.all([
      run(`SELECT COUNT(*)::int AS cnt FROM product WHERE deleted_at IS NULL`),
      run(`SELECT COALESCE(SUM(quantity),0)::int AS total FROM inventory_stock`),
      run(`SELECT ROUND(AVG(min_stock_level)::numeric,2) AS avg FROM product WHERE deleted_at IS NULL`),
      run(`SELECT MIN(max_capacity)::int AS mn, MAX(max_capacity)::int AS mx, ROUND(AVG(max_capacity)::numeric,2) AS avg FROM warehouse_location`),
      run(`SELECT status, COUNT(*)::int AS cnt, COALESCE(SUM(total_cost),0)::numeric AS total_cost FROM supply_order GROUP BY status ORDER BY status`),
      run(`SELECT p.sku_code, p.name, COALESCE(SUM(st.quantity),0)::int AS total_qty FROM product p LEFT JOIN inventory_stock st ON st.product_id = p.product_id AND st.quantity > 0 WHERE p.deleted_at IS NULL GROUP BY p.product_id, p.sku_code, p.name ORDER BY total_qty DESC, p.sku_code`),
      run(`SELECT zone, COUNT(*)::int AS locations_cnt, SUM(max_capacity)::int AS total_cap FROM warehouse_location GROUP BY zone ORDER BY zone`),
      run(`SELECT movement_type, created_by, COUNT(*)::int AS cnt, COALESCE(SUM(quantity),0)::int AS total_qty FROM inventory_movement GROUP BY movement_type, created_by ORDER BY movement_type, created_by`),
      run(`SELECT p.sku_code, p.name, COUNT(si.order_id)::int AS supplies_cnt, COALESCE(ROUND(AVG(si.unit_price)::numeric,2),0) AS avg_price, COALESCE(SUM(si.quantity*si.unit_price),0)::numeric AS total_value FROM product p LEFT JOIN (supply_item si JOIN supply_order o ON o.order_id = si.order_id AND o.status = 'received') ON si.product_id = p.product_id WHERE p.deleted_at IS NULL GROUP BY p.product_id, p.sku_code, p.name ORDER BY p.sku_code`),
      run(`SELECT l.location_code, l.zone, COALESCE(SUM(st.quantity),0)::int AS total_qty FROM warehouse_location l LEFT JOIN inventory_stock st ON st.location_id = l.location_id GROUP BY l.location_id, l.location_code, l.zone HAVING COALESCE(SUM(st.quantity),0) > 100 ORDER BY total_qty DESC`),
      run(`SELECT s.company_name, COUNT(o.order_id)::int AS orders_cnt, COALESCE(SUM(o.total_cost),0)::numeric AS total_cost FROM supplier s LEFT JOIN supply_order o ON o.supplier_id = s.supplier_id AND o.status = 'received' GROUP BY s.supplier_id, s.company_name HAVING COALESCE(SUM(o.total_cost),0) > 30000 ORDER BY total_cost DESC`),
      run(`SELECT p.sku_code, p.name, COUNT(st.location_id)::int AS locs_cnt FROM product p JOIN inventory_stock st ON st.product_id = p.product_id AND st.quantity > 0 WHERE p.deleted_at IS NULL GROUP BY p.product_id, p.sku_code, p.name HAVING COUNT(st.location_id) > 1 ORDER BY locs_cnt DESC, p.sku_code`),
      run(`SELECT o.order_number, s.company_name, o.total_cost, o.status FROM supply_order o INNER JOIN supplier s ON s.supplier_id = o.supplier_id ORDER BY o.order_id`),
      run(`SELECT s.company_name, COUNT(o.order_id)::int AS orders_cnt FROM supplier s LEFT JOIN supply_order o ON o.supplier_id = s.supplier_id WHERE s.deleted_at IS NULL GROUP BY s.supplier_id, s.company_name ORDER BY s.company_name`),
      run(`SELECT l.location_code, si.order_id, si.quantity FROM warehouse_location l RIGHT JOIN supply_item si ON si.location_id = l.location_id ORDER BY l.location_code NULLS LAST, si.order_id`),
      run(`SELECT p.sku_code, COALESCE(s.total_qty,0)::int AS stock_qty, COALESCE(m.moves_cnt,0)::int AS moves_cnt FROM product p LEFT JOIN (SELECT product_id, SUM(quantity) AS total_qty FROM inventory_stock GROUP BY product_id) s ON s.product_id = p.product_id LEFT JOIN (SELECT product_id, COUNT(*) AS moves_cnt FROM inventory_movement GROUP BY product_id) m ON m.product_id = p.product_id WHERE p.deleted_at IS NULL ORDER BY p.sku_code`),
      run(`SELECT p.sku_code, l.location_code FROM product p CROSS JOIN warehouse_location l WHERE p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM inventory_stock st WHERE st.product_id = p.product_id AND st.location_id = l.location_id AND st.quantity > 0) ORDER BY p.sku_code, l.location_code`),
      run(`SELECT p.sku_code, p.name, COALESCE(SUM(st.quantity),0)::int AS total_qty, ROUND(100.0 * COALESCE(SUM(st.quantity),0) / NULLIF((SELECT SUM(st2.quantity) FROM inventory_stock st2 JOIN product p2 ON p2.product_id = st2.product_id WHERE p2.deleted_at IS NULL AND st2.quantity > 0),0), 2) AS share_pct FROM product p LEFT JOIN inventory_stock st ON st.product_id = p.product_id AND st.quantity > 0 WHERE p.deleted_at IS NULL GROUP BY p.product_id, p.sku_code, p.name ORDER BY share_pct DESC NULLS LAST, p.sku_code`),
      run(`SELECT DISTINCT p.sku_code, p.name FROM product p WHERE p.product_id IN (SELECT si.product_id FROM supply_item si JOIN supply_order o ON o.order_id = si.order_id WHERE o.status = 'cancelled') ORDER BY p.sku_code`),
      run(`SELECT p.sku_code, p.name FROM product p WHERE p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM inventory_movement m WHERE m.product_id = p.product_id) ORDER BY p.sku_code`),
      run(`SELECT p.sku_code, p.name, COALESCE(SUM(st.quantity),0)::int AS total_qty FROM product p LEFT JOIN inventory_stock st ON st.product_id = p.product_id AND st.quantity > 0 WHERE p.deleted_at IS NULL GROUP BY p.product_id, p.sku_code, p.name HAVING COALESCE(SUM(st.quantity),0) < (SELECT AVG(t) FROM (SELECT SUM(st2.quantity) AS t FROM inventory_stock st2 JOIN product p2 ON p2.product_id = st2.product_id WHERE p2.deleted_at IS NULL AND st2.quantity > 0 GROUP BY st2.product_id) x) ORDER BY total_qty`),
      run(`SELECT sku_code, name, locs_cnt, avg_qty FROM (SELECT p.sku_code, p.name, COUNT(st.location_id)::int AS locs_cnt, ROUND(AVG(st.quantity)::numeric,2) AS avg_qty FROM product p JOIN inventory_stock st ON st.product_id = p.product_id AND st.quantity > 0 WHERE p.deleted_at IS NULL GROUP BY p.product_id, p.sku_code, p.name) x WHERE locs_cnt > 1 ORDER BY locs_cnt DESC, sku_code`),
      run(`SELECT s.company_name, COUNT(DISTINCT o.order_id)::int AS orders_cnt, COALESCE(SUM(si.quantity*si.unit_price),0)::numeric AS total_value FROM supplier s JOIN supply_order o ON o.supplier_id = s.supplier_id AND o.status = 'received' JOIN supply_item si ON si.order_id = o.order_id GROUP BY s.supplier_id, s.company_name ORDER BY total_value DESC`),
      run(`SELECT l.location_code, l.zone, COALESCE(SUM(si.quantity*si.unit_price),0)::numeric AS total_value FROM warehouse_location l JOIN supply_item si ON si.location_id = l.location_id JOIN supply_order o ON o.order_id = si.order_id AND o.status = 'received' GROUP BY l.location_id, l.location_code, l.zone ORDER BY total_value DESC`),
      run(`SELECT fl.location_code, m.movement_type, COUNT(*)::int AS cnt, COALESCE(SUM(m.quantity),0)::int AS total_qty FROM inventory_movement m JOIN warehouse_location fl ON fl.location_id = m.from_location_id GROUP BY fl.location_id, fl.location_code, m.movement_type ORDER BY fl.location_code, m.movement_type`),
      run(`SELECT p.sku_code, p.name, p.min_stock_level, COALESCE(SUM(st.quantity),0)::int AS total_qty FROM product p LEFT JOIN inventory_stock st ON st.product_id = p.product_id WHERE p.deleted_at IS NULL GROUP BY p.product_id, p.sku_code, p.name, p.min_stock_level HAVING COALESCE(SUM(st.quantity),0) < p.min_stock_level ORDER BY total_qty`),
    ]);
    const supplierRanking = await getSupplierRanking(db);
    const denseRankByStock = await getProductStockRanking(db);
    let mvStockSummary = { rows: [] };
    try { mvStockSummary = await db.raw('SELECT mv.* FROM mv_product_stock_summary mv JOIN product p ON p.product_id = mv.product_id WHERE p.deleted_at IS NULL ORDER BY mv.total_qty DESC'); } catch (e) { /* MV may not exist */ }
    res.render('reports', {
      totalProducts: totalProducts.rows[0],
      totalStock: totalStock.rows[0],
      avgMinStock: avgMinStock.rows[0],
      capacityStats: capacityStats.rows[0],
      ordersByStatus: ordersByStatus.rows,
      stockByProduct: stockByProduct.rows,
      locationsByZone: locationsByZone.rows,
      movementsByTypeAuthor: movementsByTypeAuthor.rows,
      avgPriceByProduct: avgPriceByProduct.rows,
      locationsStockOver100: locationsStockOver100.rows,
      suppliersOver30000: suppliersOver30000.rows,
      productsInMultipleLocations: productsInMultipleLocations.rows,
      innerOrdersSuppliers: innerOrdersSuppliers.rows,
      leftSuppliers: leftSuppliers.rows,
      rightLocationsItems: rightLocationsItems.rows,
      fullProductsStockMovements: fullProductsStockMovements.rows,
      crossMissingPairs: crossMissingPairs.rows,
      shareByProduct: shareByProduct.rows,
      productsFromCancelled: productsFromCancelled.rows,
      productsNoMovements: productsNoMovements.rows,
      productsBelowAvgStock: productsBelowAvgStock.rows,
      productsInMultipleWithAvg: productsInMultipleWithAvg.rows,
      receivedBySupplier: receivedBySupplier.rows,
      valueByLocation: valueByLocation.rows,
      movementsByFromLocation: movementsByFromLocation.rows,
      denseRankByStock,
      lowStock: lowStock.rows,
      mvStockSummary: mvStockSummary.rows,
      supplierRanking,
    });
  } catch (err) { next(err); }
});

// Обробка помилок
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  const clientError = err.status >= 400 && err.status < 500;
  const status = clientError ? err.status : 500;
  const message = clientError ? 'Некоректний запит.' : 'Внутрішня помилка сервера.';
  if (req.is('application/json')) return res.status(status).json({ error: message });
  res.status(status).send(`<h1>Помилка</h1><pre>${message}</pre><a href="/">На головну</a>`);
});

const port = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(port, () => {
    console.log(`WMS працює: http://localhost:${port}`);
  });
}

module.exports = { app };