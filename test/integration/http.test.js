const { db } = require('../../src/db');
const { app } = require('../../src/server');
const { getSupplierRanking } = require('../../src/queries/supplierRanking');

const stamp = Date.now();
let server;
let base;

const post = (path, body = {}) => fetch(base + path, { method: 'POST', body: new URLSearchParams(body), redirect: 'manual' });
const get = (path) => fetch(base + path);

const supplierData = (name) => ({
  company_name: name, contact_person: 'Contact', phone: '+380000000000', email: `${name}@example.com`, address: 'Address',
});
const productData = (sku) => ({ sku_code: sku, name: sku, unit: 'piece', min_stock_level: '0' });
const locationData = (code, cap = '100') => ({ location_code: code, zone: code, shelf_number: code, max_capacity: cap });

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
});
