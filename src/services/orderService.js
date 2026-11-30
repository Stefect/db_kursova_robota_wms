const { db } = require('../db');

async function receiveOrder(orderId) {
  const trx = await db.transaction();
  try {
    const updated = await trx('supply_order')
      .where({ order_id: orderId, status: 'draft' })
      .update({ status: 'received' })
      .returning('order_id');
    if (!updated || updated.length === 0) {
      await trx.rollback();
      const err = new Error('Накладна не в статусі «чернетка» або не існує.');
      err.status = 400;
      throw err;
    }

    const items = await trx('supply_item')
      .where({ order_id: orderId })
      .select('product_id', 'location_id', 'quantity');
    if (items.length === 0) {
      await trx.rollback();
      const err = new Error('Накладна без позицій не може бути оприбуткована.');
      err.status = 400;
      throw err;
    }

    const planned = {};
    for (const it of items) {
      planned[it.location_id] = (planned[it.location_id] || 0) + it.quantity;
    }
    for (const [locId, addQty] of Object.entries(planned)) {
      const cap = await trx('warehouse_location as wl')
        .leftJoin('inventory_stock as st', 'st.location_id', 'wl.location_id')
        .where('wl.location_id', locId)
        .groupBy('wl.location_id', 'wl.max_capacity')
        .select('wl.max_capacity', trx.raw('COALESCE(SUM(st.quantity), 0)::int as used'))
        .first();
      if (cap && cap.used + addQty > cap.max_capacity) {
        await trx.rollback();
        const err = new Error(`Перевищено місткість комірки (завантажено ${cap.used} з ${cap.max_capacity}).`);
        err.status = 400;
        throw err;
      }
    }

    for (const it of items) {
      await trx('inventory_stock')
        .insert({ product_id: it.product_id, location_id: it.location_id, quantity: it.quantity })
        .onConflict(['product_id', 'location_id'])
        .merge({ quantity: trx.raw('inventory_stock.quantity + EXCLUDED.quantity') });
    }

    await trx.commit();
  } catch (err) {
    try { await trx.rollback(); } catch (e) { /* already rolled back */ }
    throw err;
  }
}

async function createOrderWithItems({ order_number, supplier_id, items }) {
  if (!order_number || !String(order_number).trim()) {
    const err = new Error('Номер накладної обов’язковий.');
    err.status = 400;
    throw err;
  }
  if (!supplier_id || !Number.isFinite(Number(supplier_id))) {
    const err = new Error('Постачальник обов’язковий.');
    err.status = 400;
    throw err;
  }
  if (!Array.isArray(items) || items.length === 0) {
    const err = new Error('Потрібна хоча б одна позиція.');
    err.status = 400;
    throw err;
  }
  for (const it of items) {
    if (!it || !it.product_id || !it.location_id ||
        !Number.isFinite(Number(it.quantity)) || Number(it.quantity) <= 0 ||
        !Number.isFinite(Number(it.unit_price)) || Number(it.unit_price) < 0) {
      const err = new Error('Некоректні дані позиції.');
      err.status = 400;
      throw err;
    }
  }
  const trx = await db.transaction();
  try {
    const [order] = await trx('supply_order').insert({
      order_number: order_number.trim(),
      supplier_id: Number(supplier_id),
      status: 'draft',
      total_cost: 0,
    }).returning('order_id');
    const orderId = order.order_id;

    let total = 0;
    for (const it of items) {
      await trx('supply_item').insert({
        order_id: orderId,
        product_id: Number(it.product_id),
        location_id: Number(it.location_id),
        quantity: Number(it.quantity),
        unit_price: Number(it.unit_price),
        batch_number: it.batch_number || 'BATCH',
        expiry_date: it.expiry_date || null,
      });
      total += Number(it.quantity) * Number(it.unit_price);
    }
    await trx('supply_order').where({ order_id: orderId }).update({ total_cost: total });

    await trx.commit();
    return orderId;
  } catch (err) {
    try { await trx.rollback(); } catch (e) { /* already rolled back */ }
    throw err;
  }
}

module.exports = { receiveOrder, createOrderWithItems };
