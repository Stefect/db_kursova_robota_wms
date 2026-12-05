const suppliers = [
  { company_name: 'ТОВ Електро', contact_person: 'Іван Петренко', phone: '+380441112233', email: 'info@electro.ua', address: 'м. Київ, вул. Хрещатик, 21' },
  { company_name: 'Логістик Плюс', contact_person: 'Олена Коваль', phone: '+380502223344', email: 'sales@logplus.com', address: 'м. Львів, вул. Городоцька, 105' },
];

const products = [
  { sku_code: 'SKU-UTP-5E', name: 'Кабель UTP Cat5e', description: 'Бухта 305м', unit: 'box', min_stock_level: 10 },
  { sku_code: 'SKU-RJ45-100', name: 'Конектор RJ-45', description: 'Упаковка 100 шт', unit: 'box', min_stock_level: 25 },
  { sku_code: 'SKU-PATCH-1M', name: 'Патч-корд UTP 1м', description: 'Готовий кабель', unit: 'piece', min_stock_level: 50 },
];

const locations = [
  { location_code: 'LOC-A-1', zone: 'Зона А', shelf_number: 'Стелаж 1', cell_number: '1', max_capacity: 500 },
  { location_code: 'LOC-A-2', zone: 'Зона А', shelf_number: 'Стелаж 1', cell_number: '2', max_capacity: 500 },
  { location_code: 'LOC-B-1', zone: 'Зона Б', shelf_number: 'Стелаж 1', cell_number: '1', max_capacity: 2000 },
];

exports.seed = async function (knex) {
  await knex('supplier').insert(suppliers).onConflict('email').ignore();
  await knex('product').insert(products).onConflict('sku_code').ignore();
  await knex('warehouse_location').insert(locations).onConflict().ignore();

  const p = await knex('product').whereIn('sku_code', products.map((x) => x.sku_code)).select('product_id', 'sku_code');
  const l = await knex('warehouse_location').whereIn('location_code', locations.map((x) => x.location_code)).select('location_id', 'location_code');
  const s = await knex('supplier').whereIn('email', suppliers.map((x) => x.email)).select('supplier_id', 'email');

  const pid = Object.fromEntries(p.map((r) => [r.sku_code, r.product_id]));
  const lid = Object.fromEntries(l.map((r) => [r.location_code, r.location_id]));
  const sid = s.find((r) => r.email === suppliers[0].email).supplier_id;

  await knex('inventory_stock').insert([
    { product_id: pid['SKU-UTP-5E'], location_id: lid['LOC-A-1'], quantity: 10 },
    { product_id: pid['SKU-RJ45-100'], location_id: lid['LOC-A-1'], quantity: 100 },
  ]).onConflict(['product_id', 'location_id']).ignore();

  const inserted = await knex('supply_order').insert({
    order_number: 'DEMO-001', supplier_id: sid, total_cost: 0, status: 'draft',
  }).onConflict('order_number').ignore().returning('order_id');

  const existing = await knex('supply_order').where({ order_number: 'DEMO-001' }).first();
  const orderId = inserted?.[0]?.order_id || existing?.order_id;

  if (orderId) {
    await knex('supply_item').insert({
      order_id: orderId, product_id: pid['SKU-UTP-5E'], location_id: lid['LOC-A-1'],
      quantity: 5, unit_price: 2500.00, batch_number: 'DEMO-BATCH',
    }).onConflict(['order_id', 'product_id']).ignore();
  }
};