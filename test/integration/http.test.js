const { db } = require('../../src/db');
const { app } = require('../../src/server');
const { getSupplierRanking } = require('../../src/queries/supplierRanking');
const { getProductStockRanking } = require('../../src/queries/productStockRanking');

const stamp = Date.now();
let server;
let base;

const post = (path, body = {}) => fetch(base + path, { method: 'POST', body: new URLSearchParams(body), redirect: 'manual' });
const get = (path) => fetch(base + path);

const supplierData = (name) => ({
  company_name: name, contact_person: 'Contact', phone: '+380000000000', email: `${name}@example.com`, address: 'Address',
});
const productData = (sku) => ({ sku_code: sku, name: sku, unit: 'piece', min_stock_level: '0' });
const locationData = (code, cap = '100') => ({ location_code: code, zone: code, shelf_number: code, cell_number: '1', max_capacity: cap });
const cellData = (code, zone, cell, shelf = 'S1') => ({ location_code: code, zone, shelf_number: shelf, cell_number: cell, max_capacity: '100' });
const postJson = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const extra = { supplierIds: [], productIds: [], locationIds: [] };

const seedSupplier = async (tag, deleted = false) => {
  const [row] = await db('supplier').insert({
    company_name: `HTTP-X-${tag}-${stamp}`,
    contact_person: 'Contact',
    phone: '+380000000000',
    email: `x-${tag}-${stamp}@example.com`,
    address: 'Address',
    deleted_at: deleted ? db.fn.now() : null,
  }).returning('supplier_id');
  extra.supplierIds.push(row.supplier_id);
  return row.supplier_id;
};

const seedProduct = async (tag) => {
  const code = `HTTP-X-${tag}-${stamp}`;
  const [row] = await db('product').insert({ sku_code: code, name: code, unit: 'piece', min_stock_level: 0 }).returning('product_id');
  extra.productIds.push(row.product_id);
  return row.product_id;
};

const seedLocation = async (tag) => {
  const code = `HTTP-X-${tag}-${stamp}`;
  const [row] = await db('warehouse_location').insert({ location_code: code, zone: code, shelf_number: code, max_capacity: 1000 }).returning('location_id');
  extra.locationIds.push(row.location_id);
  return row.location_id;
};

const cleanupExtra = async () => {
  const orders = db('supply_order').whereIn('supplier_id', extra.supplierIds).select('order_id');
  await db('supply_item').whereIn('order_id', orders).del();
  await db('supply_order').whereIn('supplier_id', extra.supplierIds).del();
  await db('inventory_movement').whereIn('product_id', extra.productIds).del();
  await db('inventory_movement').whereIn('from_location_id', extra.locationIds).del();
  await db('inventory_movement').whereIn('to_location_id', extra.locationIds).del();
  await db('inventory_stock').whereIn('product_id', extra.productIds).del();
  await db('inventory_stock').whereIn('location_id', extra.locationIds).del();
  await db('product').whereIn('product_id', extra.productIds).del();
  await db('warehouse_location').whereIn('location_id', extra.locationIds).del();
  await db('supplier').whereIn('supplier_id', extra.supplierIds).del();
};

const sid = () => db('supplier').where({ company_name: `HTTP-S-${stamp}` }).first();
const pid = () => db('product').where({ sku_code: `HTTP-P-${stamp}` }).first();
const lid = () => db('warehouse_location').where({ location_code: `HTTP-L-${stamp}` }).first();

beforeAll((done) => {
  server = app.listen(0, () => {
    base = `http://127.0.0.1:${server.address().port}`;
    done();
  });
});

afterAll(async () => {
  await cleanupExtra();
  const supplier = await sid();
  const product = await pid();
  if (supplier) {
    const orders = db('supply_order').where({ supplier_id: supplier.supplier_id }).select('order_id');
    await db('supply_item').whereIn('order_id', orders).del();
    await db('supply_order').where({ supplier_id: supplier.supplier_id }).del();
    await db('supplier').where({ supplier_id: supplier.supplier_id }).del();
  }
  if (product) {
    await db('inventory_stock').where({ product_id: product.product_id }).del();
    await db('product').where({ product_id: product.product_id }).del();
  }
  await db('warehouse_location').where({ location_code: `HTTP-L-${stamp}` }).del();
  await db.raw('REFRESH MATERIALIZED VIEW mv_product_stock_summary');
  await new Promise((resolve) => server.close(resolve));
  await db.destroy();
});

describe('HTTP-маршрути (інтеграційні)', () => {
  test('створення довідників', async () => {
    expect((await post('/suppliers', supplierData(`HTTP-S-${stamp}`))).status).toBe(302);
    expect((await post('/products', productData(`HTTP-P-${stamp}`))).status).toBe(302);
    expect((await post('/locations', locationData(`HTTP-L-${stamp}`))).status).toBe(302);
  });

  test('дубль артикула -> 400', async () => {
    expect((await post('/products', productData(`HTTP-P-${stamp}`))).status).toBe(400);
  });

  test('некоректні дані товару та комірки повертають 400, неіснуючі записи — 404', async () => {
    expect((await post('/products', { sku_code: `HTTP-BAD-${stamp}` })).status).toBe(400);
    const product = await seedProduct('invalidedit');
    expect((await post(`/products/${product}`, { sku_code: `HTTP-BAD-EDIT-${stamp}` })).status).toBe(400);
    const maxProductId = Number((await db('product').max('product_id as max').first()).max || 0);
    const missingProductId = maxProductId + 1;
    expect((await get(`/products/${missingProductId}/edit`)).status).toBe(404);
    expect((await post(`/products/${missingProductId}`, productData(`HTTP-MISSING-${stamp}`))).status).toBe(404);

    expect((await post('/locations', { location_code: '', zone: 'Z', shelf_number: 'S', max_capacity: 'invalid' })).status).toBe(400);
    const location = await seedLocation('invalidedit');
    expect((await post(`/locations/${location}`, locationData(`HTTP-X-invalidedit-${stamp}`, 'invalid'))).status).toBe(400);
    const maxLocationId = Number((await db('warehouse_location').max('location_id as max').first()).max || 0);
    const missingLocationId = maxLocationId + 1;
    expect((await get(`/locations/${missingLocationId}/edit`)).status).toBe(404);
    expect((await post(`/locations/${missingLocationId}`, locationData('HTTP-MISSING-LOC', '100'))).status).toBe(404);
  });

  test('форма позиції для неіснуючої накладної -> 404, як у сусідніх маршрутах', async () => {
    const maxOrderId = Number((await db('supply_order').max('order_id as max').first()).max || 0);
    const missingOrderId = maxOrderId + 1;
    expect((await get(`/orders/${missingOrderId}/items/new`)).status).toBe(404);
    expect((await get(`/orders/${missingOrderId}`)).status).toBe(404);
  });

  test.each(['/', '/products', '/suppliers', '/locations', '/orders', '/stock', '/movements', '/reports', '/orders/new', '/movements/new'])(
    'сторінка %s відкривається',
    async (path) => {
      expect((await get(path)).status).toBe(200);
    },
  );

  test('пошук повертає створений товар', async () => {
    const html = await (await get(`/products?q=HTTP-P-${stamp}`)).text();
    expect(html).toContain(`HTTP-P-${stamp}`);
  });

  test('повторний параметр пошуку повертає 400', async () => {
    expect((await get('/stock?q=a&q=b')).status).toBe(400);
  });

  test('пошук сприймає % і _ та \\ буквально', async () => {
    await seedProduct('lk%a');
    await seedProduct('lkxa');
    await seedProduct('lk_b');
    await seedProduct('lkyb');
    await seedProduct('lk\\c');
    const search = async (q) => (await get(`/products?q=${encodeURIComponent(q)}`)).text();

    const percentHtml = await search('HTTP-X-lk%');
    expect(percentHtml).toContain('Знайдено: 1');
    expect(percentHtml).toContain(`HTTP-X-lk%a-${stamp}`);
    expect(percentHtml).not.toContain(`HTTP-X-lkxa-${stamp}`);

    const underscoreHtml = await search('HTTP-X-lk_b');
    expect(underscoreHtml).toContain('Знайдено: 1');
    expect(underscoreHtml).toContain(`HTTP-X-lk_b-${stamp}`);
    expect(underscoreHtml).not.toContain(`HTTP-X-lkyb-${stamp}`);

    const backslashRes = await get(`/products?q=${encodeURIComponent('HTTP-X-lk\\')}`);
    expect(backslashRes.status).toBe(200);
    expect(await backslashRes.text()).toContain(`HTTP-X-lk\\c-${stamp}`);

    const allPercent = await search('%');
    expect(allPercent).toContain('Знайдено: 1');
    expect(allPercent).toContain(`HTTP-X-lk%a-${stamp}`);
  });

  test('пошук і пагінація працюють для залишків та журналу рухів', async () => {
    const stockRows = [];
    for (let i = 0; i < 13; i += 1) {
      const suffix = `search-stock-${String(i).padStart(2, '0')}`;
      const product = await seedProduct(suffix);
      const location = await seedLocation(suffix);
      stockRows.push({ product_id: product, location_id: location, quantity: i + 1 });
    }
    await db('inventory_stock').insert(stockRows);

    const stockSearch = await (await get(`/stock?q=${encodeURIComponent(`HTTP-X-search-stock-05-${stamp}`)}`)).text();
    expect(stockSearch).toContain('Знайдено: 1');
    expect(stockSearch).toContain(`HTTP-X-search-stock-05-${stamp}`);

    const stockPage1 = await (await get(`/stock?q=HTTP-X-search-stock-&page=1`)).text();
    const stockPage2 = await (await get(`/stock?q=HTTP-X-search-stock-&page=2`)).text();
    const rowCount = (html) => (html.split('<tbody>')[1].split('</tbody>')[0].match(/<tr>/g) || []).length;
    expect(rowCount(stockPage1)).toBe(12);
    expect(rowCount(stockPage2)).toBe(1);
    expect(stockPage1).toContain(`HTTP-X-search-stock-00-${stamp}`);
    expect(stockPage1).not.toContain(`HTTP-X-search-stock-12-${stamp}`);
    expect(stockPage2).toContain(`HTTP-X-search-stock-12-${stamp}`);

    const movementProduct = await seedProduct('search-movement');
    const fromLocation = await seedLocation('search-movement');
    const movementRows = Array.from({ length: 13 }, (_, i) => ({
      movement_type: 'write_off',
      product_id: movementProduct,
      from_location_id: fromLocation,
      quantity: 1,
      reason: `HTTP-X-journal-page-${stamp}-${String(i).padStart(2, '0')}`,
      created_by: 'test',
      movement_date: new Date(Date.now() - i * 60 * 1000),
    }));
    await db('inventory_movement').insert(movementRows);

    const destination = await seedLocation('search-movement-destination');
    await db('inventory_movement').insert([
      {
        movement_type: 'write_off',
        product_id: movementProduct,
        from_location_id: fromLocation,
        quantity: 1,
        reason: `HTTP-X-type-movement-${stamp}`,
        created_by: 'test',
      },
      {
        movement_type: 'transfer',
        product_id: movementProduct,
        from_location_id: fromLocation,
        to_location_id: destination,
        quantity: 1,
        reason: `HTTP-X-type-movement-${stamp}`,
        created_by: 'test',
      },
    ]);

    const movementSearch = await (await get(`/movements?q=${encodeURIComponent(`HTTP-X-journal-page-${stamp}-05`)}`)).text();
    expect(movementSearch).toContain('Знайдено: 1');
    expect(movementSearch).toContain(`HTTP-X-journal-page-${stamp}-05`);

    const movementPage1 = await (await get(`/movements?q=HTTP-X-journal-page-${stamp}&type=write_off&page=1`)).text();
    const movementPage2 = await (await get(`/movements?q=HTTP-X-journal-page-${stamp}&type=write_off&page=2`)).text();
    expect(rowCount(movementPage1)).toBe(12);
    expect(rowCount(movementPage2)).toBe(1);
    expect(movementPage1).toContain(`HTTP-X-journal-page-${stamp}-00`);
    expect(movementPage1).not.toContain(`HTTP-X-journal-page-${stamp}-12`);
    expect(movementPage2).toContain(`HTTP-X-journal-page-${stamp}-12`);
    expect(movementPage1).toContain(`type=write_off&page=2`);

    const transferFilter = await (await get(`/movements?q=HTTP-X-type-movement-${stamp}&type=transfer`)).text();
    expect(transferFilter).toContain('Знайдено: 1');
    const transferBody = transferFilter.split('<tbody>')[1].split('</tbody>')[0];
    expect(transferBody).toContain('transfer');
    expect(transferBody).not.toContain('write_off');
    const writeOffFilter = await (await get(`/movements?q=HTTP-X-type-movement-${stamp}&type=write_off`)).text();
    expect(writeOffFilter).toContain('Знайдено: 1');
    const writeOffBody = writeOffFilter.split('<tbody>')[1].split('</tbody>')[0];
    expect(writeOffBody).toContain('write_off');
    expect(writeOffBody).not.toContain('transfer');
    expect((await get('/movements?type=invalid')).status).toBe(400);
  });

  test('сторінка накладних містить кнопку створення накладної', async () => {
    const html = await (await get('/orders')).text();
    expect(html).toContain('href="/orders/new">Нова накладна</a>');
  });

  test('нульові залишки відсутні у списку, але товари відображаються у звітах з нулем', async () => {
    const stocked = await seedProduct('nzstk');
    const empty = await seedProduct('nzempty');
    const stockedCode = `HTTP-X-nzstk-${stamp}`;
    const emptyCode = `HTTP-X-nzempty-${stamp}`;
    const stockedLocation = await seedLocation('nzstock');
    const emptyLocation = await seedLocation('nzempty');
    const emptyLocationCode = `HTTP-X-nzempty-${stamp}`;
    await db('inventory_stock').insert([
      { product_id: stocked, location_id: stockedLocation, quantity: 5 },
      { product_id: stocked, location_id: emptyLocation, quantity: 0 },
      { product_id: empty, location_id: emptyLocation, quantity: 0 },
    ]);

    const stockHtml = await (await get(`/stock?q=${stockedCode}`)).text();
    expect(stockHtml).toContain(`HTTP-X-nzstock-${stamp}`);
    expect(stockHtml).not.toContain(emptyLocationCode);
    const emptyStockHtml = await (await get(`/stock?q=${emptyCode}`)).text();
    expect(emptyStockHtml).toContain('Немає даних');

    await db.raw('REFRESH MATERIALIZED VIEW mv_product_stock_summary');
    const reportsHtml = await (await get('/reports')).text();
    const stockByProduct = reportsHtml.split('<h3>2.1 Залишки по товарах</h3>')[1].split('<h3>2.2')[0];
    expect(stockByProduct).toContain(stockedCode);
    expect(stockByProduct).toContain(`<td>${emptyCode}</td><td>${emptyCode}</td><td>0</td>`);

    const shareByProduct = reportsHtml.split('<h3>5.1 Скалярний: частка кожного товару в загальному залишку</h3>')[1].split('<h3>5.2')[0];
    expect(shareByProduct).toContain(`<td>${emptyCode}</td><td>${emptyCode}</td><td>0</td>`);

    const ranking = reportsHtml.split('<h3>7.1 DENSE_RANK за залишком</h3>')[1].split('</section>')[0];
    const emptyRankRow = ranking.split('<tr>').find((row) => row.includes(`<td>${emptyCode}</td>`));
    expect(emptyRankRow).toContain('<td>0</td>');

    const multipleLocations = reportsHtml.split('<h3>3.3 Товари у більше ніж одній комірці</h3>')[1].split('<h2>4.')[0];
    expect(multipleLocations).not.toContain(stockedCode);
    const summary = reportsHtml.split('<h2>Денормалізація: матеріалізоване представлення mv_product_stock_summary</h2>')[1].split('</section>')[0];
    expect(summary).toContain(`<td>${stockedCode}</td><td>${stockedCode}</td><td>5</td><td>1</td>`);
    expect(summary).toContain(`<td>${emptyCode}</td><td>${emptyCode}</td><td>0</td><td>0</td>`);
  });

  test('список залишків: один товар у кількох комірках сортується за кодом комірки', async () => {
    const product = await seedProduct('sortp');
    const later = await seedLocation('sortz');
    const earlier = await seedLocation('sorta');
    await db('inventory_stock').insert([
      { product_id: product, location_id: later, quantity: 3 },
      { product_id: product, location_id: earlier, quantity: 4 },
    ]);

    const html = await (await get(`/stock?q=HTTP-X-sortp-${stamp}`)).text();
    expect(html.indexOf(`HTTP-X-sorta-${stamp}`)).toBeGreaterThan(-1);
    expect(html.indexOf(`HTTP-X-sorta-${stamp}`)).toBeLessThan(html.indexOf(`HTTP-X-sortz-${stamp}`));
  });

  test('звіт постачальників понад 30000 враховує лише отримані накладні', async () => {
    const unreceivedSupplier = await seedSupplier('thresholdunreceived');
    const receivedSupplier = await seedSupplier('thresholdreceived');
    await db('supply_order').insert([
      { order_number: `HTTP-TH-D-${stamp}`, supplier_id: unreceivedSupplier, status: 'draft', total_cost: 20000 },
      { order_number: `HTTP-TH-C-${stamp}`, supplier_id: unreceivedSupplier, status: 'cancelled', total_cost: 20000 },
      { order_number: `HTTP-TH-R-${stamp}`, supplier_id: receivedSupplier, status: 'received', total_cost: 31000 },
    ]);

    const html = await (await get('/reports')).text();
    const supplierRows = html.split('<h3>3.2 Постачальники із сумою накладних > 30000</h3>')[1].split('<h3>3.3')[0];
    expect(supplierRows).toContain(`HTTP-X-thresholdreceived-${stamp}`);
    expect(supplierRows).not.toContain(`HTTP-X-thresholdunreceived-${stamp}`);
  });

  test('оптимістичне блокування: застаріла version -> 409', async () => {
    const { supplier_id } = await sid();
    const body = { ...supplierData(`HTTP-S-${stamp}`), version: '1' };
    expect((await post(`/suppliers/${supplier_id}`, body)).status).toBe(302);
    expect((await post(`/suppliers/${supplier_id}`, body)).status).toBe(409);
  });

  test('накладна: створення, оприбуткування, заборона скасування та видалення', async () => {
    const { supplier_id } = await sid();
    const { product_id } = await pid();
    const { location_id } = await lid();
    expect((await post('/orders', { order_number: `HTTP-O-${stamp}`, supplier_id })).status).toBe(302);
    const { order_id } = await db('supply_order').where({ order_number: `HTTP-O-${stamp}` }).first();
    const item = { product_id, location_id, quantity: '5', unit_price: '10', batch_number: 'B' };
    expect((await post(`/orders/${order_id}/items`, item)).status).toBe(302);
    expect((await get(`/orders/${order_id}`)).status).toBe(200);
    expect((await post(`/orders/${order_id}/receive`)).status).toBe(302);
    expect((await post(`/orders/${order_id}/cancel`)).status).toBe(409);
    expect((await post(`/orders/${order_id}/delete`)).status).toBe(400);
  });

  test('аналітичний запит: рейтинг рахує вартість отриманих накладних', async () => {
    const rows = await getSupplierRanking(db);
    const row = rows.find((r) => r.company_name === `HTTP-S-${stamp}`);
    expect(row.orders_cnt).toBe(1);
    expect(Number(row.total_value)).toBe(50);
  });

  test('оновлення комірки: місткість менша за залишок -> 409', async () => {
    const { location_id } = await lid();
    expect((await post(`/locations/${location_id}`, locationData(`HTTP-L-${stamp}`, '1'))).status).toBe(409);
    expect((await post(`/locations/${location_id}`, locationData(`HTTP-L-${stamp}`, '200'))).status).toBe(302);
    expect((await lid()).max_capacity).toBe(200);
  });

  test('переміщення з некоректною кількістю -> 400', async () => {
    const { product_id } = await pid();
    const { location_id } = await lid();
    const res = await post('/movements', { movement_type: 'write_off', product_id, from_location_id: location_id, quantity: '-1', created_by: 'test' });
    expect(res.status).toBe(400);
  });

  test('жорстке видалення накладної-чернетки', async () => {
    const { supplier_id } = await sid();
    await post('/orders', { order_number: `HTTP-D-${stamp}`, supplier_id });
    const { order_id } = await db('supply_order').where({ order_number: `HTTP-D-${stamp}` }).first();
    expect((await post(`/orders/${order_id}/delete`)).status).toBe(302);
    expect(await db('supply_order').where({ order_id }).first()).toBeUndefined();
  });

  test('soft delete товару, повторний -> 409', async () => {
    const { product_id } = await pid();
    expect((await post(`/products/${product_id}/soft-delete`)).status).toBe(302);
    expect((await post(`/products/${product_id}/soft-delete`)).status).toBe(409);
  });

  test('POST /movements JSON: 201 із сутністю, 400 з полем error', async () => {
    const product = await seedProduct('mvj');
    const from = await seedLocation('mvjf');
    const to = await seedLocation('mvjt');
    await db('inventory_stock').insert({ product_id: product, location_id: from, quantity: 10 });
    const payload = { movement_type: 'transfer', product_id: product, from_location_id: from, to_location_id: to, quantity: 3, reason: 'json', created_by: 'test' };
    const created = await postJson('/movements', payload);
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({
      movement_type: 'transfer',
      product: { id: product },
      from_location: { id: from, stock_after: 7 },
      to_location: { id: to, stock_after: 3 },
    });
    const missing = await postJson('/movements', { ...payload, to_location_id: 999999999 });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: 'Комірку-отримувача не знайдено.' });
    const invalid = await postJson('/movements', { ...payload, quantity: -1 });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toHaveProperty('error');
  });

  test.each([
    ['product_id', 1e20, 'Товар обов’язковий.'],
    ['quantity', true, 'Кількість має бути цілим числом > 0.'],
  ])('POST /movements JSON: некоректне %s повертає 400', async (field, value, error) => {
    const response = await postJson('/movements', {
      movement_type: 'write_off',
      product_id: 1,
      from_location_id: 1,
      quantity: 1,
      created_by: 'test',
      [field]: value,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
  });

  test.each([
    ['reason', 'r'.repeat(256), 'Причина не може бути довшою за 255 символів.'],
    ['created_by', 'u'.repeat(101), 'Автор не може бути довшим за 100 символів.'],
  ])('POST /movements JSON: задовгий %s повертає 400 з конкретним повідомленням', async (field, value, error) => {
    const product = await seedProduct(`mvlong-${field}`);
    const location = await seedLocation(`mvlong-${field}`);
    const response = await postJson('/movements', {
      movement_type: 'write_off',
      product_id: product,
      from_location_id: location,
      quantity: 1,
      reason: 'Reason',
      created_by: 'User',
      [field]: value,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
  });

  test('POST /movements: некоректний JSON -> 400 з полем error', async () => {
    const res = await fetch(base + '/movements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"movement_type":' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Некоректний запит.' });
  });

  test('POST /orders: деактивований постачальник -> 400, накладна не створена', async () => {
    const supplier = await seedSupplier('ordoff', true);
    const number = `HTTP-DO-${stamp}`;
    expect((await post('/orders', { order_number: number, supplier_id: supplier })).status).toBe(400);
    expect(await db('supply_order').where({ order_number: number }).first()).toBeUndefined();
  });

  test('POST /locations/:id/delete: порожня комірка видаляється, комірка з залишками -> 400', async () => {
    const empty = await seedLocation('lde');
    expect((await post(`/locations/${empty}/delete`)).status).toBe(302);
    expect(await db('warehouse_location').where({ location_id: empty }).first()).toBeUndefined();
    const busy = await seedLocation('ldb');
    const product = await seedProduct('ldb');
    await db('inventory_stock').insert({ product_id: product, location_id: busy, quantity: 1 });
    expect((await post(`/locations/${busy}/delete`)).status).toBe(400);
    expect(await db('warehouse_location').where({ location_id: busy }).first()).toBeTruthy();
  });

  test('POST /orders/:id/items/:productId/delete: видаляє позицію, перераховує total_cost, оприбуткована -> 400', async () => {
    const supplier = await seedSupplier('itm');
    const first = await seedProduct('itm1');
    const second = await seedProduct('itm2');
    const location = await seedLocation('itm');
    const [draft] = await db('supply_order').insert({ order_number: `HTTP-IT-${stamp}`, supplier_id: supplier, status: 'draft', total_cost: 35 }).returning('order_id');
    await db('supply_item').insert([
      { order_id: draft.order_id, product_id: first, location_id: location, quantity: 2, unit_price: 10, batch_number: 'B1' },
      { order_id: draft.order_id, product_id: second, location_id: location, quantity: 3, unit_price: 5, batch_number: 'B2' },
    ]);
    expect((await post(`/orders/${draft.order_id}/items/${first}/delete`)).status).toBe(302);
    expect((await db('supply_item').where({ order_id: draft.order_id })).map((i) => i.product_id)).toEqual([second]);
    expect(Number((await db('supply_order').where({ order_id: draft.order_id }).first()).total_cost)).toBe(15);
    const [received] = await db('supply_order').insert({ order_number: `HTTP-IR-${stamp}`, supplier_id: supplier, status: 'received', total_cost: 15 }).returning('order_id');
    await db('supply_item').insert({ order_id: received.order_id, product_id: second, location_id: location, quantity: 3, unit_price: 5, batch_number: 'B3' });
    expect((await post(`/orders/${received.order_id}/items/${second}/delete`)).status).toBe(400);
    expect(await db('supply_item').where({ order_id: received.order_id, product_id: second }).first()).toBeTruthy();
  });

  test('POST /suppliers/:id/soft-delete: 302, повторно 409, зникає зі списку', async () => {
    const supplier = await seedSupplier('sdl');
    const search = `/suppliers?q=HTTP-X-sdl-${stamp}`;
    expect(await (await get(search)).text()).toContain(`/suppliers/${supplier}/edit`);
    expect((await post(`/suppliers/${supplier}/soft-delete`)).status).toBe(302);
    expect((await post(`/suppliers/${supplier}/soft-delete`)).status).toBe(409);
    expect(await (await get(search)).text()).not.toContain(`/suppliers/${supplier}/edit`);
  });

  test('getProductStockRanking: суми по товарах, відносний rnk і без деактивованих', async () => {
    const location = await seedLocation('rnk');
    const top = await seedProduct('rnka');
    const mid = await seedProduct('rnkb');
    const tie = await seedProduct('rnkc');
    const hidden = await seedProduct('rnkd');
    const empty = await seedProduct('rnke');
    await db('inventory_stock').insert([
      { product_id: top, location_id: location, quantity: 50 },
      { product_id: mid, location_id: location, quantity: 20 },
      { product_id: tie, location_id: location, quantity: 20 },
      { product_id: hidden, location_id: location, quantity: 999 },
      { product_id: empty, location_id: location, quantity: 0 },
    ]);
    await db('product').where({ product_id: hidden }).update({ deleted_at: db.fn.now() });
    const rows = await getProductStockRanking(db);
    const row = (tag) => rows.find((r) => r.sku_code === `HTTP-X-${tag}-${stamp}`);
    expect(row('rnka')).toMatchObject({ total_qty: 50 });
    expect(row('rnkb')).toMatchObject({ total_qty: 20 });
    expect(row('rnkc')).toMatchObject({ total_qty: 20 });
    expect(row('rnka').rnk).toBeLessThan(row('rnkb').rnk);
    expect(row('rnkb').rnk).toBe(row('rnkc').rnk);
    expect(row('rnkd')).toBeUndefined();
    expect(row('rnke')).toMatchObject({ total_qty: 0 });
    expect(row('rnke').rnk).toBeGreaterThan(row('rnka').rnk);
  });

  test('комірка: номер обов’язковий, до 50 символів; різні комірки на стелажі дозволені; повна адреса -> 400/409', async () => {
    const zone = `HTTP-X-cell-${stamp}`;
    const cellCodes = { a: `HTTP-X-cell-A-${stamp}`, b: `HTTP-X-cell-B-${stamp}`, c: `HTTP-X-cell-C-${stamp}` };
    const withoutCell = cellData(cellCodes.a, zone, '1');
    delete withoutCell.cell_number;
    expect((await post('/locations', withoutCell)).status).toBe(400);
    expect((await post('/locations', cellData(cellCodes.a, zone, '   '))).status).toBe(400);
    expect((await post('/locations', cellData(cellCodes.a, zone, 'C'.repeat(51)))).status).toBe(400);
    expect(await db('warehouse_location').where({ zone }).first()).toBeUndefined();

    expect((await post('/locations', cellData(cellCodes.a, zone, '1'))).status).toBe(302);
    expect((await post('/locations', cellData(cellCodes.b, zone, '2'))).status).toBe(302);
    const created = await db('warehouse_location').where({ zone }).select('location_id', 'location_code', 'cell_number');
    extra.locationIds.push(...created.map((row) => row.location_id));
    expect(created.map((row) => row.cell_number).sort()).toEqual(['1', '2']);

    const duplicate = await post('/locations', cellData(cellCodes.c, zone, '1'));
    expect(duplicate.status).toBe(400);
    expect(await duplicate.text()).toContain('адресою (зона, стелаж, комірка) вже існує');

    const cellB = created.find((row) => row.location_code === cellCodes.b);
    const toDuplicate = await post(`/locations/${cellB.location_id}`, cellData(cellCodes.b, zone, '1'));
    expect(toDuplicate.status).toBe(409);
    expect((await db('warehouse_location').where({ location_id: cellB.location_id }).first()).cell_number).toBe('2');
    expect((await post(`/locations/${cellB.location_id}`, cellData(cellCodes.b, zone, '3'))).status).toBe(302);
    expect((await db('warehouse_location').where({ location_id: cellB.location_id }).first()).cell_number).toBe('3');
  });

  test('POST /orders/:id/items/:productId/delete: видалення останньої позиції -> total_cost 0', async () => {
    const supplier = await seedSupplier('lastitm');
    const product = await seedProduct('lastitm');
    const location = await seedLocation('lastitm');
    const [order] = await db('supply_order').insert({ order_number: `HTTP-LI-${stamp}`, supplier_id: supplier, status: 'draft', total_cost: 20 }).returning('order_id');
    await db('supply_item').insert({ order_id: order.order_id, product_id: product, location_id: location, quantity: 4, unit_price: 5, batch_number: 'B4' });
    expect((await post(`/orders/${order.order_id}/items/${product}/delete`)).status).toBe(302);
    expect(await db('supply_item').where({ order_id: order.order_id }).first()).toBeUndefined();
    expect(Number((await db('supply_order').where({ order_id: order.order_id }).first()).total_cost)).toBe(0);
  });
});

describe('валідація вводу (інтеграційні)', () => {
  let seq = 0;
  const omit = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));
  const fixtures = async () => {
    const n = ++seq;
    return { supplier: await seedSupplier(`v${n}`), product: await seedProduct(`v${n}`), location: await seedLocation(`v${n}`) };
  };
  const orderCount = async (supplier) => Number((await db('supply_order').where({ supplier_id: supplier }).count('* as c').first()).c);
  const itemFor = (f, overrides = {}) => ({ product_id: f.product, location_id: f.location, quantity: 2, unit_price: 5, batch_number: 'B1', ...overrides });
  const withItems = (f, overrides = {}) => postJson('/orders/with-items', {
    order_number: `HTTP-V-${stamp}-${++seq}`, supplier_id: f.supplier, items: [itemFor(f)], ...overrides,
  });

  test('POST /orders/with-items: некоректна структура позицій -> 400', async () => {
    const f = await fixtures();
    for (const items of [[null], 'abc', {}, [[1]], []]) {
      const res = await withItems(f, { items });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.any(String) });
    }
    expect(await orderCount(f.supplier)).toBe(0);
  });

  test('POST /orders/with-items: id, кількість і ціна поза int4/NUMERIC, булеві та масиви -> 400', async () => {
    const f = await fixtures();
    const cases = [
      { items: [itemFor(f, { quantity: 2147483648 })] },
      { items: [itemFor(f, { quantity: true })] },
      { items: [itemFor(f, { quantity: [2] })] },
      { items: [itemFor(f, { product_id: 2147483648 })] },
      { items: [itemFor(f, { product_id: false })] },
      { items: [itemFor(f, { location_id: 0 })] },
      { items: [itemFor(f, { location_id: [1] })] },
      { items: [itemFor(f, { unit_price: 100000000 })] },
      { items: [itemFor(f, { unit_price: -1 })] },
      { supplier_id: 2147483648 },
      { supplier_id: [f.supplier] },
    ];
    for (const overrides of cases) expect((await withItems(f, overrides)).status).toBe(400);
    expect(await orderCount(f.supplier)).toBe(0);
  });

  test('POST /orders/with-items: сума накладної поза NUMERIC(10,2) -> 400', async () => {
    const f = await fixtures();
    const res = await withItems(f, { items: [itemFor(f, { quantity: 2147483647, unit_price: 1 })] });
    expect(res.status).toBe(400);
    expect(await orderCount(f.supplier)).toBe(0);
  });

  test('POST /orders/with-items: неправильна дата придатності, задовгі номер і партія -> 400', async () => {
    const f = await fixtures();
    const cases = [
      { items: [itemFor(f, { expiry_date: '2026-02-30' })] },
      { items: [itemFor(f, { expiry_date: 'abc' })] },
      { items: [itemFor(f, { batch_number: 'B'.repeat(51) })] },
      { order_number: 'N'.repeat(51) },
    ];
    for (const overrides of cases) expect((await withItems(f, overrides)).status).toBe(400);
    expect(await orderCount(f.supplier)).toBe(0);
  });

  test('POST /orders/with-items: коректні дані створюють накладну з сумою', async () => {
    const f = await fixtures();
    const res = await withItems(f, { items: [itemFor(f, { quantity: 3, unit_price: 2.5, expiry_date: '2030-01-31' })] });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(Number(body.total_cost)).toBe(7.5);
    expect(body.items).toHaveLength(1);
  });

  test('POST /orders: відсутні поля, неправильна дата і задовгий номер -> 400 з поясненням', async () => {
    const f = await fixtures();
    const supplier = String(f.supplier);
    const cases = [
      [{ supplier_id: supplier }, 'Номер накладної обов’язковий.'],
      [{ order_number: 'N'.repeat(51), supplier_id: supplier }, 'Номер накладної не може бути довшим за 50 символів.'],
      [{ order_number: `HTTP-V-${stamp}-a` }, 'Постачальник має бути коректним ідентифікатором.'],
      [{ order_number: `HTTP-V-${stamp}-b`, supplier_id: supplier, supply_date: 'не дата' }, 'Дата постачання має бути коректною датою.'],
    ];
    for (const [body, message] of cases) {
      const res = await post('/orders', body);
      expect(res.status).toBe(400);
      expect(await res.text()).toContain(message);
    }
    expect(await orderCount(f.supplier)).toBe(0);
  });

  test('POST /orders/:id/items: відсутні поля і помилки БД -> 400 українською без сирого тексту', async () => {
    const f = await fixtures();
    const [order] = await db('supply_order').insert({ order_number: `HTTP-IF-${stamp}`, supplier_id: f.supplier, status: 'draft', total_cost: 0 }).returning('order_id');
    const path = `/orders/${order.order_id}/items`;
    const valid = { product_id: String(f.product), location_id: String(f.location), quantity: '2', unit_price: '5', batch_number: 'B1' };
    const cases = [
      [omit(valid, 'product_id'), 'Товар має бути коректним ідентифікатором.'],
      [omit(valid, 'location_id'), 'Комірка має бути коректним ідентифікатором.'],
      [omit(valid, 'batch_number'), 'Партія обов’язкова і не може бути довшою за 50 символів.'],
      [{ ...valid, quantity: '2147483648' }, 'Кількість має бути цілим числом від 1 до 2147483647.'],
      [{ ...valid, unit_price: '100000000' }, 'Ціна має бути числом від 0 до 99999999.99.'],
      [{ ...valid, expiry_date: '2026-02-30' }, 'Термін придатності має бути датою у форматі РРРР-ММ-ДД.'],
    ];
    for (const [body, message] of cases) {
      const res = await post(path, body);
      const text = await res.text();
      expect(res.status).toBe(400);
      expect(text).toContain(message);
      expect(text).not.toMatch(/invalid input|out of range|Cannot read|violates/);
    }
    expect((await post(path, valid)).status).toBe(302);
    const duplicate = await post(path, valid);
    expect(duplicate.status).toBe(400);
    expect(await duplicate.text()).toContain('Цей товар вже є в накладній');
  });

  test.each([
    ['GET', '/orders/abc'],
    ['GET', '/orders/abc/items/new'],
    ['GET', '/orders/2147483648/items/new'],
    ['POST', '/orders/abc/receive'],
    ['POST', '/orders/abc/cancel'],
    ['POST', '/orders/abc/delete'],
    ['POST', '/orders/0/items'],
    ['POST', '/orders/1.5/items/abc/delete'],
    ['POST', '/orders/1/items/2147483648/delete'],
    ['GET', '/suppliers/abc/edit'],
    ['POST', '/suppliers/abc'],
    ['POST', '/suppliers/abc/delete'],
    ['POST', '/suppliers/abc/soft-delete'],
    ['POST', '/products/abc/delete'],
    ['POST', '/products/abc/soft-delete'],
    ['POST', '/products/2147483648/soft-delete'],
  ])('%s %s з нечисловим або поза int4 id -> 404', async (method, path) => {
    const res = method === 'GET' ? await get(path) : await post(path, supplierData(`HTTP-X-bad-${stamp}`));
    expect(res.status).toBe(404);
  });

  test('списки з надто великим номером сторінки -> 400, а не 500', async () => {
    for (const path of ['/products', '/orders', '/movements']) {
      expect((await get(`${path}?page=1000000000000000000`)).status).toBe(400);
    }
    expect((await get('/products?page=99999')).status).toBe(200);
  });

  test('POST /suppliers: відсутні, нетекстові та задовгі поля -> 400 з формою', async () => {
    const valid = supplierData(`HTTP-SV-${stamp}`);
    const cases = [
      [omit(valid, 'company_name'), 'Поле «Компанія» обов’язкове.'],
      [{ ...valid, contact_person: '   ' }, 'Поле «Контактна особа» обов’язкове.'],
      [{ ...valid, company_name: 'N'.repeat(101) }, 'Поле «Компанія» не може бути довшим за 100 символів.'],
      [{ ...valid, address: 'A'.repeat(256) }, 'Поле «Адреса» не може бути довшим за 255 символів.'],
      [{ ...valid, email: `${'e'.repeat(96)}@x.io` }, 'Поле «Email» не може бути довшим за 100 символів.'],
      [{ ...valid, phone: '380000000000' }, 'Телефон має починатися з +'],
    ];
    for (const [body, message] of cases) {
      const res = await post('/suppliers', body);
      expect(res.status).toBe(400);
      expect(await res.text()).toContain(message);
    }
    const repeated = await fetch(base + '/suppliers', { method: 'POST', body: new URLSearchParams([...Object.entries(valid), ['company_name', 'second']]) });
    expect(repeated.status).toBe(400);
  });

  test('POST /suppliers/:id: відсутня версія або задовге поле -> 400, версія не змінюється', async () => {
    const supplier = await seedSupplier('svv');
    const name = `HTTP-X-svv-${stamp}`;
    expect((await post(`/suppliers/${supplier}`, supplierData(name))).status).toBe(400);
    const res = await post(`/suppliers/${supplier}`, { ...supplierData(name), version: '1', address: 'A'.repeat(256) });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Поле «Адреса» не може бути довшим за 255 символів.');
    expect(Number((await db('supplier').where({ supplier_id: supplier }).first()).version)).toBe(1);
  });
});

describe('відмови БД і внутрішні помилки (інтеграційні)', () => {
  const send = (path, body = {}) => fetch(base + path, {
    method: 'POST', body: new URLSearchParams(body), redirect: 'manual', signal: AbortSignal.timeout(3000),
  });
  const failingTrx = () => Object.assign(jest.fn(() => { throw new Error('збій запиту'); }), {
    rollback: jest.fn(() => Promise.reject(new Error('rollback недоступний'))),
  });
  const itemBody = { product_id: '1', location_id: '1', quantity: '1', unit_price: '1', batch_number: 'B1' };

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test.each([
    ['/orders', { order_number: `HTTP-E-${stamp}`, supplier_id: '1' }],
    ['/orders/1/items', itemBody],
    ['/orders/1/items/1/delete', {}],
    ['/orders/1/delete', {}],
    ['/movements', { movement_type: 'write_off', product_id: '1', from_location_id: '1', quantity: '1', created_by: 'тест' }],
  ])('POST %s при недоступній БД -> 500, а не зависання', async (path, body) => {
    jest.spyOn(db.client, 'acquireConnection').mockRejectedValue(new Error('база недоступна'));
    expect((await send(path, body)).status).toBe(500);
  });

  test('POST /movements JSON при недоступній БД -> 500, а не зависання', async () => {
    jest.spyOn(db.client, 'acquireConnection').mockRejectedValue(new Error('база недоступна'));
    const res = await fetch(base + '/movements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ movement_type: 'write_off', product_id: 1, from_location_id: 1, quantity: 1, created_by: 'тест' }),
      signal: AbortSignal.timeout(3000),
    });
    expect(res.status).toBe(500);
  });

  test('POST /orders: внутрішня помилка без status -> 500, а не 400', async () => {
    jest.spyOn(db.client, 'transaction').mockRejectedValueOnce(new Error('збій'));
    expect((await send('/orders', { order_number: `HTTP-E-${stamp}`, supplier_id: '1' })).status).toBe(500);
  });

  test('POST /orders: повтор номера накладної -> 400 з повідомленням', async () => {
    jest.spyOn(db.client, 'transaction').mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: '23505' }));
    const res = await send('/orders', { order_number: `HTTP-E-${stamp}`, supplier_id: '1' });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Накладна з таким номером вже існує');
  });

  test.each([
    ['/orders/1/items', itemBody],
    ['/orders/1/items/1/delete', {}],
    ['/orders/1/delete', {}],
  ])('POST %s: збій запиту і відмова rollback -> 500', async (path, body) => {
    const trx = failingTrx();
    jest.spyOn(db.client, 'transaction').mockImplementationOnce((resolve) => {
      resolve(trx);
      return Promise.resolve();
    });
    expect((await send(path, body)).status).toBe(500);
    expect(trx.rollback).toHaveBeenCalled();
  });
});

describe('накладна з позиціями через форму (інтеграційні)', () => {
  const formFields = ['product_id', 'location_id', 'quantity', 'unit_price', 'batch_number', 'expiry_date'];
  const postWithItems = (fields, rows) => fetch(base + '/orders/new-with-items', {
    method: 'POST',
    body: new URLSearchParams([...Object.entries(fields), ...rows.flatMap((row) => formFields.map((field) => [field, row[field] ?? '']))]),
    redirect: 'manual',
  });
  const rowFor = (product, location, overrides = {}) => ({
    product_id: String(product), location_id: String(location), quantity: '2', unit_price: '5', batch_number: 'B-NWI', ...overrides,
  });
  const emptyRow = {};
  const orderNumber = (tag) => `HTTP-NWI-${tag}-${stamp}`;

  test('сторінка накладних містить кнопку «Накладна з позиціями»', async () => {
    expect(await (await get('/orders')).text()).toContain('href="/orders/new-with-items">Накладна з позиціями</a>');
  });

  test('форма відкривається і показує лише активних постачальників і товари', async () => {
    await seedSupplier('nwiformact');
    await seedSupplier('nwiformdel', true);
    await seedProduct('nwiformp');
    const deletedProduct = await seedProduct('nwiformdp');
    await db('product').where({ product_id: deletedProduct }).update({ deleted_at: db.fn.now() });
    const res = await get('/orders/new-with-items');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`HTTP-X-nwiformact-${stamp}`);
    expect(html).not.toContain(`HTTP-X-nwiformdel-${stamp}`);
    expect(html).toContain(`HTTP-X-nwiformp-${stamp}`);
    expect(html).not.toContain(`HTTP-X-nwiformdp-${stamp}`);
    expect(html.split('name="batch_number"').length - 1).toBe(3);
  });

  test('успішне створення: два заповнені рядки і один порожній -> 302 на накладну', async () => {
    const supplier = await seedSupplier('nwiok');
    const first = await seedProduct('nwiok1');
    const second = await seedProduct('nwiok2');
    const location = await seedLocation('nwiok');
    const number = orderNumber('ok');
    const res = await postWithItems({ order_number: number, supplier_id: String(supplier) }, [
      rowFor(first, location, { quantity: '2', unit_price: '5' }),
      emptyRow,
      rowFor(second, location, { quantity: '3', unit_price: '2.5', expiry_date: '2030-01-31' }),
    ]);
    expect(res.status).toBe(302);
    const order = await db('supply_order').where({ order_number: number }).first();
    expect(res.headers.get('location')).toBe(`/orders/${order.order_id}`);
    expect(Number(order.total_cost)).toBe(17.5);
    expect(await db('supply_item').where({ order_id: order.order_id })).toHaveLength(2);
  });

  test('жодного заповненого рядка -> 400, накладна не створюється', async () => {
    const supplier = await seedSupplier('nwinone');
    const number = orderNumber('none');
    const res = await postWithItems({ order_number: number, supplier_id: String(supplier) }, [emptyRow, emptyRow, emptyRow]);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Потрібна хоча б одна позиція.');
    expect(await db('supply_order').where({ order_number: number }).first()).toBeUndefined();
  });

  test('частково заповнений рядок -> 400 з номером рядка, збережені значення', async () => {
    const supplier = await seedSupplier('nwipart');
    const product = await seedProduct('nwipart');
    const location = await seedLocation('nwipart');
    const number = orderNumber('part');
    const res = await postWithItems({ order_number: number, supplier_id: String(supplier) }, [
      emptyRow,
      rowFor(product, location),
      { product_id: String(product), quantity: '4' },
    ]);
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('Позиція 3: заповніть товар');
    expect(html).not.toContain('Позиція 2: заповніть');
    expect(html).toContain(`value="${number}"`);
    expect(html).toContain('value="4"');
    expect(await db('supply_order').where({ order_number: number }).first()).toBeUndefined();
  });

  test('помилка валідатора у третьому рядку вказує номер 3, а не індекс 2', async () => {
    const supplier = await seedSupplier('nwiidx');
    const product = await seedProduct('nwiidx');
    const location = await seedLocation('nwiidx');
    const res = await postWithItems({ order_number: orderNumber('idx'), supplier_id: String(supplier) }, [
      emptyRow,
      rowFor(product, location),
      rowFor(product, location, { quantity: '0' }),
    ]);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Позиція 3: Кількість має бути');
  });

  test('дубль номера -> 409, введені значення збережено, нових записів немає', async () => {
    const supplier = await seedSupplier('nwidup');
    const product = await seedProduct('nwidup');
    const location = await seedLocation('nwidup');
    const number = orderNumber('dup');
    await db('supply_order').insert({ order_number: number, supplier_id: supplier, status: 'draft', total_cost: 0 });
    const res = await postWithItems({ order_number: number, supplier_id: String(supplier) }, [rowFor(product, location, { batch_number: 'B-KEEP' }), emptyRow]);
    expect(res.status).toBe(409);
    const html = await res.text();
    expect(html).toContain('Накладна з таким номером уже існує');
    expect(html).toContain(`value="${number}"`);
    expect(html).toContain('value="B-KEEP"');
    expect(html).toContain(`value="${product}" selected`);
    expect(Number((await db('supply_order').where({ supplier_id: supplier }).count('* as c').first()).c)).toBe(1);
  });

  test('деактивований товар -> 400, накладна не створюється', async () => {
    const supplier = await seedSupplier('nwidel');
    const product = await seedProduct('nwidel');
    const location = await seedLocation('nwidel');
    await db('product').where({ product_id: product }).update({ deleted_at: db.fn.now() });
    const number = orderNumber('del');
    const res = await postWithItems({ order_number: number, supplier_id: String(supplier) }, [rowFor(product, location)]);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Один із товарів не існує або деактивований.');
    expect(await db('supply_order').where({ order_number: number }).first()).toBeUndefined();
  });
});
