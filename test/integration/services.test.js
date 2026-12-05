const { db } = require('../../src/db');
const orderService = require('../../src/services/orderService');
const movementService = require('../../src/services/movementService');
const locationService = require('../../src/services/locationService');

async function makeSupplier(suffix) {
  const [s] = await db('supplier').insert({
    company_name: 'Svc Supplier ' + suffix,
    contact_person: 'Contact',
    phone: '+380000000000',
    email: 'svc' + suffix + '@example.com',
    address: 'Address',
  }).returning('supplier_id');
  return s.supplier_id;
}

async function makeProduct(suffix) {
  const [p] = await db('product').insert({
    sku_code: 'SVC-SKU-' + suffix,
    name: 'Svc Product ' + suffix,
    unit: 'piece',
    min_stock_level: 0,
  }).returning('product_id');
  return p.product_id;
}

async function makeLocation(suffix, cap = 1000) {
  const [l] = await db('warehouse_location').insert({
    location_code: 'SVC-LOC-' + suffix,
    zone: 'SvcZone ' + suffix,
    shelf_number: 'SvcShelf ' + suffix,
    max_capacity: cap,
  }).returning('location_id');
  return l.location_id;
}

async function cleanup(ids) {
  if (ids.productIds?.length) await db('inventory_movement').whereIn('product_id', ids.productIds).del();
  if (ids.movementIds?.length) await db('inventory_movement').whereIn('movement_id', ids.movementIds).del();
  if (ids.orderIds?.length) await db('supply_item').whereIn('order_id', ids.orderIds).del();
  if (ids.orderIds?.length) await db('supply_order').whereIn('order_id', ids.orderIds).del();
  if (ids.orderId) await db('supply_item').where({ order_id: ids.orderId }).del();
  if (ids.orderId) await db('supply_order').where({ order_id: ids.orderId }).del();
  if (ids.productIds?.length) await db('inventory_stock').whereIn('product_id', ids.productIds).del();
  if (ids.productIds?.length) await db('product').whereIn('product_id', ids.productIds).del();
  if (ids.locationIds?.length) await db('warehouse_location').whereIn('location_id', ids.locationIds).del();
  if (ids.supplierIds?.length) await db('supplier').whereIn('supplier_id', ids.supplierIds).del();
}

describe('Сервіси (інтеграційні)', () => {
  let ids;
  beforeEach(() => { ids = { productIds: [], locationIds: [], supplierIds: [], movementIds: [] }; });

  afterEach(async () => { await cleanup(ids); });

  afterAll(async () => { await db.destroy(); });

  test('updateLocation: некоректні дані -> 400', async () => {
    const lid = await makeLocation('update-invalid');
    ids.locationIds.push(lid);
    await expect(locationService.updateLocation(lid, {
      location_code: '',
      zone: 'Zone',
      shelf_number: 'Shelf',
      cell_number: '1',
      max_capacity: 10,
    })).rejects.toMatchObject({ status: 400 });
  });

  test('updateLocation: неіснуюча комірка -> 404', async () => {
    const lid = await makeLocation('update-missing');
    ids.locationIds.push(lid);
    await db('warehouse_location').where({ location_id: lid }).del();
    await expect(locationService.updateLocation(lid, {
      location_code: 'MISSING',
      zone: 'Zone',
      shelf_number: 'Shelf',
      cell_number: '1',
      max_capacity: 10,
    })).rejects.toMatchObject({ status: 404 });
  });

  test('updateLocation: місткість нижча за залишок -> 409', async () => {
    const pid = await makeProduct('update-capacity');
    const lid = await makeLocation('update-capacity', 10);
    ids.productIds.push(pid);
    ids.locationIds.push(lid);
    await db('inventory_stock').insert({ product_id: pid, location_id: lid, quantity: 10 });
    await expect(locationService.updateLocation(lid, {
      location_code: 'SVC-LOC-update-capacity',
      zone: 'SvcZone update-capacity',
      shelf_number: 'SvcShelf update-capacity',
      cell_number: '1',
      max_capacity: 9,
    })).rejects.toMatchObject({ status: 409 });
  });

  test('receiveOrder: оприбутковує накладну і оновлює залишки', async () => {
    const sid = await makeSupplier('recv');
    const pid = await makeProduct('recv');
    const lid = await makeLocation('recv');
    ids.supplierIds.push(sid); ids.productIds.push(pid); ids.locationIds.push(lid);
    const [order] = await db('supply_order').insert({ order_number: 'SVC-RECV-' + Date.now(), supplier_id: sid, status: 'draft' }).returning('order_id');
    const orderId = order.order_id;
    ids.orderId = orderId;
    await db('supply_item').insert({ order_id: orderId, product_id: pid, location_id: lid, quantity: 3, unit_price: 10, batch_number: 'B' });
    await orderService.receiveOrder(orderId);
    const o = await db('supply_order').where({ order_id: orderId }).first();
    expect(o.status).toBe('received');
    const st = await db('inventory_stock').where({ product_id: pid, location_id: lid }).first();
    expect(st.quantity).toBe(3);
  });

  test('receiveOrder: не чернетка -> 400', async () => {
    const sid = await makeSupplier('draft');
    const pid = await makeProduct('draft');
    const lid = await makeLocation('draft');
    ids.supplierIds.push(sid); ids.productIds.push(pid); ids.locationIds.push(lid);
    const [order] = await db('supply_order').insert({ order_number: 'SVC-DRAFT-' + Date.now(), supplier_id: sid, status: 'received' }).returning('order_id');
    const orderId = order.order_id;
    ids.orderId = orderId;
    await expect(orderService.receiveOrder(orderId)).rejects.toMatchObject({ status: 400 });
  });

  test('receiveOrder: без позицій -> 400', async () => {
    const sid = await makeSupplier('nopos');
    ids.supplierIds.push(sid);
    const [order] = await db('supply_order').insert({ order_number: 'SVC-NOPOS-' + Date.now(), supplier_id: sid, status: 'draft' }).returning('order_id');
    const orderId = order.order_id;
    ids.orderId = orderId;
    await expect(orderService.receiveOrder(orderId)).rejects.toMatchObject({ status: 400 });
  });

  test('receiveOrder: перевищення місткості -> 400 і без змін', async () => {
    const sid = await makeSupplier('cap');
    const pid = await makeProduct('cap');
    const lid = await makeLocation('cap', 2);
    ids.supplierIds.push(sid); ids.productIds.push(pid); ids.locationIds.push(lid);
    await db('inventory_stock').insert({ product_id: pid, location_id: lid, quantity: 2 });
    const [order] = await db('supply_order').insert({ order_number: 'SVC-CAP-' + Date.now(), supplier_id: sid, status: 'draft' }).returning('order_id');
    const orderId = order.order_id;
    ids.orderId = orderId;
    await db('supply_item').insert({ order_id: orderId, product_id: pid, location_id: lid, quantity: 1, unit_price: 1, batch_number: 'B' });
    await expect(orderService.receiveOrder(orderId)).rejects.toMatchObject({ status: 400 });
    const o = await db('supply_order').where({ order_id: orderId }).first();
    expect(o.status).toBe('draft');
  });

  test('createMovement: недостатній залишок -> 400', async () => {
    const pid = await makeProduct('mv');
    const lid = await makeLocation('mv');
    ids.productIds.push(pid); ids.locationIds.push(lid);
    await db('inventory_stock').insert({ product_id: pid, location_id: lid, quantity: 0 });
    await expect(movementService.createMovement({
      movement_type: 'write_off', product_id: pid, from_location_id: lid, to_location_id: null, quantity: 5, reason: 't', created_by: 'test',
    })).rejects.toMatchObject({ status: 400 });
  });

  test('createOrderWithItems: створює накладну з позиціями в транзакції', async () => {
    const sid = await makeSupplier('cwi');
    const pid = await makeProduct('cwi');
    const lid = await makeLocation('cwi');
    ids.supplierIds.push(sid); ids.productIds.push(pid); ids.locationIds.push(lid);
    const created = await orderService.createOrderWithItems({
      order_number: 'SVC-CWI-' + Date.now(),
      supplier_id: sid,
      items: [{ product_id: pid, location_id: lid, quantity: 2, unit_price: 5.5, batch_number: 'B' }],
    });
    const orderId = created.order_id;
    ids.orderId = orderId;
    expect(created.items).toHaveLength(1);
    const o = await db('supply_order').where({ order_id: orderId }).first();
    expect(o.status).toBe('draft');
    expect(Number(o.total_cost)).toBeCloseTo(11.0, 2);
    const items = await db('supply_item').where({ order_id: orderId });
    expect(items.length).toBe(1);
  });

  test('createOrderWithItems: помилка відкочує всю транзакцію', async () => {
    const sid = await makeSupplier('cwifail');
    const pid = await makeProduct('cwifail');
    const lid = await makeLocation('cwifail');
    ids.supplierIds.push(sid); ids.productIds.push(pid); ids.locationIds.push(lid);
    const orderNumber = 'SVC-CWIFAIL-' + Date.now();
    await expect(orderService.createOrderWithItems({
      order_number: orderNumber,
      supplier_id: sid,
      items: [
        { product_id: pid, location_id: lid, quantity: 1, unit_price: 1, batch_number: 'B1' },
        { product_id: pid, location_id: lid, quantity: 1, unit_price: 1, batch_number: 'B2' },
      ],
    })).rejects.toThrow();
    const orders = await db('supply_order').where({ order_number: orderNumber });
    expect(orders.length).toBe(0);
  });

  test('createOrderWithItems: дубль номера накладної -> 409', async () => {
    const sid = await makeSupplier('dup');
    const pid = await makeProduct('dup');
    const lid = await makeLocation('dup');
    ids.supplierIds.push(sid); ids.productIds.push(pid); ids.locationIds.push(lid);
    const payload = {
      order_number: 'SVC-DUP-' + Date.now(),
      supplier_id: sid,
      items: [{ product_id: pid, location_id: lid, quantity: 1, unit_price: 1, batch_number: 'B' }],
    };
    const created = await orderService.createOrderWithItems(payload);
    ids.orderId = created.order_id;
    await expect(orderService.createOrderWithItems(payload)).rejects.toMatchObject({ status: 409 });
  });

  test('createOrderWithItems: деактивований постачальник -> 400', async () => {
    const sid = await makeSupplier('inactive');
    const pid = await makeProduct('inactive');
    const lid = await makeLocation('inactive');
    ids.supplierIds.push(sid); ids.productIds.push(pid); ids.locationIds.push(lid);
    await db('supplier').where({ supplier_id: sid }).update({ deleted_at: db.fn.now() });
    await expect(orderService.createOrderWithItems({
      order_number: 'SVC-INACT-' + Date.now(),
      supplier_id: sid,
      items: [{ product_id: pid, location_id: lid, quantity: 1, unit_price: 1, batch_number: 'B' }],
    })).rejects.toMatchObject({ status: 400 });
  });

  test('cancelOrder: скасовує чернетку, повторне скасування -> 409', async () => {
    const sid = await makeSupplier('cancel');
    ids.supplierIds.push(sid);
    const [order] = await db('supply_order').insert({ order_number: 'SVC-CANCEL-' + Date.now(), supplier_id: sid, status: 'draft' }).returning('order_id');
    ids.orderId = order.order_id;
    await orderService.cancelOrder(order.order_id);
    const o = await db('supply_order').where({ order_id: order.order_id }).first();
    expect(o.status).toBe('cancelled');
    await expect(orderService.cancelOrder(order.order_id)).rejects.toMatchObject({ status: 409 });
  });

  test('createMovement: transfer оновлює залишки і створює запис', async () => {
    const pid = await makeProduct('tr');
    const fromLid = await makeLocation('from');
    const toLid = await makeLocation('to');
    ids.productIds.push(pid); ids.locationIds.push(fromLid, toLid);
    await db('inventory_stock').insert({ product_id: pid, location_id: fromLid, quantity: 10 });
    await movementService.createMovement({
      movement_type: 'transfer', product_id: pid, from_location_id: fromLid, to_location_id: toLid, quantity: 3, reason: 't', created_by: 'test',
    });
    const from = await db('inventory_stock').where({ product_id: pid, location_id: fromLid }).first();
    const to = await db('inventory_stock').where({ product_id: pid, location_id: toLid }).first();
    expect(from.quantity).toBe(7);
    expect(to.quantity).toBe(3);
    const mv = await db('inventory_movement').where({ product_id: pid, created_by: 'test' }).first();
    expect(mv).toBeTruthy();
    ids.movementIds.push(mv.movement_id);
  });

  test('createMovement: transfer повертає сутність із залишками після операції', async () => {
    const pid = await makeProduct('ent');
    const fromLid = await makeLocation('entf');
    const toLid = await makeLocation('entt');
    ids.productIds.push(pid); ids.locationIds.push(fromLid, toLid);
    await db('inventory_stock').insert({ product_id: pid, location_id: fromLid, quantity: 10 });
    const mv = await movementService.createMovement({
      movement_type: 'transfer', product_id: pid, from_location_id: fromLid, to_location_id: toLid, quantity: 4, reason: 'ent', created_by: 'test',
    });
    ids.movementIds.push(mv.movement_id);
    expect(mv).toMatchObject({
      movement_id: expect.any(Number),
      movement_type: 'transfer',
      quantity: 4,
      reason: 'ent',
      created_by: 'test',
      product: { id: pid, sku_code: 'SVC-SKU-ent', name: 'Svc Product ent' },
      from_location: { id: fromLid, location_code: 'SVC-LOC-entf', stock_after: 6 },
      to_location: { id: toLid, location_code: 'SVC-LOC-entt', stock_after: 4 },
    });
  });

  test('createMovement: write_off повертає сутність з to_location null', async () => {
    const pid = await makeProduct('wo');
    const lid = await makeLocation('wo');
    ids.productIds.push(pid); ids.locationIds.push(lid);
    await db('inventory_stock').insert({ product_id: pid, location_id: lid, quantity: 5 });
    const mv = await movementService.createMovement({
      movement_type: 'write_off', product_id: pid, from_location_id: lid, to_location_id: null, quantity: 2, reason: 'wo', created_by: 'test',
    });
    ids.movementIds.push(mv.movement_id);
    expect(mv.to_location).toBeNull();
    expect(mv.from_location).toMatchObject({ id: lid, location_code: 'SVC-LOC-wo', stock_after: 3 });
  });

  test('createMovement: деактивований товар можна списати', async () => {
    const pid = await makeProduct('deact');
    const lid = await makeLocation('deact');
    ids.productIds.push(pid); ids.locationIds.push(lid);
    await db('inventory_stock').insert({ product_id: pid, location_id: lid, quantity: 4 });
    await db('product').where({ product_id: pid }).update({ deleted_at: db.fn.now() });
    const mv = await movementService.createMovement({
      movement_type: 'write_off', product_id: pid, from_location_id: lid, to_location_id: null, quantity: 4, reason: 't', created_by: 'test',
    });
    ids.movementIds.push(mv.movement_id);
    expect(mv.from_location.stock_after).toBe(0);
  });

  test('createMovement: неіснуючий товар -> 400 без записів у журналі', async () => {
    const pid = await makeProduct('ghost');
    const lid = await makeLocation('ghost');
    ids.locationIds.push(lid);
    await db('product').where({ product_id: pid }).del();
    await expect(movementService.createMovement({
      movement_type: 'write_off', product_id: pid, from_location_id: lid, to_location_id: null, quantity: 1, reason: 't', created_by: 'test',
    })).rejects.toMatchObject({ status: 400, message: 'Товар не знайдено.' });
    const cnt = await db('inventory_movement').where({ from_location_id: lid }).count('* as cnt').first();
    expect(Number(cnt.cnt)).toBe(0);
  });

  test('createMovement: неіснуюча комірка-отримувач -> 400 без змін залишків і журналу', async () => {
    const pid = await makeProduct('noto');
    const fromLid = await makeLocation('notof');
    const gone = await makeLocation('noto-gone');
    ids.productIds.push(pid); ids.locationIds.push(fromLid);
    await db('inventory_stock').insert({ product_id: pid, location_id: fromLid, quantity: 10 });
    await db('warehouse_location').where({ location_id: gone }).del();
    await expect(movementService.createMovement({
      movement_type: 'transfer', product_id: pid, from_location_id: fromLid, to_location_id: gone, quantity: 3, reason: 't', created_by: 'test',
    })).rejects.toMatchObject({ status: 400, message: 'Комірку-отримувача не знайдено.' });
    const stock = await db('inventory_stock').where({ product_id: pid, location_id: fromLid }).first();
    expect(stock.quantity).toBe(10);
    const cnt = await db('inventory_movement').where({ product_id: pid }).count('* as cnt').first();
    expect(Number(cnt.cnt)).toBe(0);
  });

  test('receiveOrder і createMovement паралельно на спільних комірках: без deadlock', async () => {
    const stamp = Date.now();
    const sid = await makeSupplier('dl' + stamp);
    const pidA = await makeProduct('dlA' + stamp);
    const pidB = await makeProduct('dlB' + stamp);
    const lidA = await makeLocation('dlA' + stamp, 5000);
    const lidB = await makeLocation('dlB' + stamp, 5000);
    ids.supplierIds.push(sid);
    ids.productIds.push(pidA, pidB);
    ids.locationIds.push(lidA, lidB);
    ids.orderIds = [];
    await db('inventory_stock').insert({ product_id: pidA, location_id: lidA, quantity: 200 });
    await db('inventory_stock').insert({ product_id: pidB, location_id: lidB, quantity: 0 });

    const rounds = 5;
    for (let i = 0; i < rounds; i += 1) {
      const [order] = await db('supply_order').insert({
        order_number: `SVC-DL-${stamp}-${i}`,
        supplier_id: sid,
        status: 'draft',
      }).returning('order_id');
      const orderId = order.order_id;
      ids.orderIds.push(orderId);
      await db('supply_item').insert([
        { order_id: orderId, product_id: pidA, location_id: lidA, quantity: 2, unit_price: 1, batch_number: `DLA${i}` },
        { order_id: orderId, product_id: pidB, location_id: lidB, quantity: 2, unit_price: 1, batch_number: `DLB${i}` },
      ]);

      const results = await Promise.allSettled([
        orderService.receiveOrder(orderId),
        movementService.createMovement({
          movement_type: 'transfer',
          product_id: pidA,
          from_location_id: lidA,
          to_location_id: lidB,
          quantity: 3,
          reason: 'deadlock-test',
          created_by: 'test',
        }),
      ]);

      for (const res of results) {
        if (res.status === 'rejected') {
          expect(res.reason?.code).not.toBe('40P01');
          throw res.reason;
        }
      }
    }

    const fromStock = await db('inventory_stock').where({ product_id: pidA, location_id: lidA }).first();
    const toStock = await db('inventory_stock').where({ product_id: pidA, location_id: lidB }).first();
    expect(fromStock.quantity).toBe(200 + rounds * 2 - rounds * 3);
    expect(toStock.quantity).toBe(rounds * 3);
  });
});