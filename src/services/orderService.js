const { db } = require('../db');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function cancelOrder(orderId) {
  const affected = await db('supply_order')
    .where({ order_id: orderId, status: 'draft' })
    .update({ status: 'cancelled' });
  if (affected === 0) throw httpError(409, 'Скасувати можна лише наявну накладну в статусі «чернетка».');
}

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
    const plannedIds = Object.keys(planned).map(Number).sort((a, b) => a - b);
    for (const locId of plannedIds) {
      const addQty = planned[locId];
      const loc = await trx('warehouse_location').where('location_id', locId).forUpdate().first();
      if (!loc) continue;
      const usedRow = await trx('inventory_stock').where('location_id', locId).sum('quantity as used').first();
      const used = Number(usedRow?.used || 0);
      if (used + addQty > loc.max_capacity) {
        await trx.rollback();
        const err = new Error(`Перевищено місткість комірки (завантажено ${used} з ${loc.max_capacity}).`);
        err.status = 400;
        throw err;
      }
    }

    const orderedItems = [...items].sort((a, b) => (a.location_id - b.location_id) || (a.product_id - b.product_id));
    for (const it of orderedItems) {
      await trx('inventory_stock')
        .insert({ product_id: it.product_id, location_id: it.location_id, quantity: it.quantity })
        .onConflict(['product_id', 'location_id'])
        .merge({ quantity: trx.raw('inventory_stock.quantity + EXCLUDED.quantity') });
    }

    await trx.commit();
    try { await db.raw('REFRESH MATERIALIZED VIEW CONCURRENTLY mv_product_stock_summary'); } catch (e) { /* MV may not exist */ }
  } catch (err) {
    try { await trx.rollback(); } catch (e) { /* already rolled back */ }
    throw err;
  }
}

async function createOrderWithItems(payload) {
  const { validateCreateOrderWithItems } = require('../validators/orderValidator');
  const data = validateCreateOrderWithItems(payload);

  const trx = await db.transaction();
  try {
    const supplier = await trx('supplier').where({ supplier_id: data.supplier_id }).whereNull('deleted_at').forShare().first();
    if (!supplier) throw httpError(400, 'Постачальник не існує або деактивований.');

    const productIds = [...new Set(data.items.map((it) => it.product_id))];
    const active = await trx('product').whereIn('product_id', productIds).whereNull('deleted_at').forShare().select('product_id');
    if (active.length !== productIds.length) throw httpError(400, 'Один із товарів не існує або деактивований.');

    const [order] = await trx('supply_order').insert({
      order_number: data.order_number,
      supplier_id: data.supplier_id,
      status: 'draft',
      total_cost: 0,
    }).returning('order_id');
    const orderId = order.order_id;

    let total = 0;
    for (const it of data.items) {
      await trx('supply_item').insert({
        order_id: orderId,
        product_id: it.product_id,
        location_id: it.location_id,
        quantity: it.quantity,
        unit_price: it.unit_price,
        batch_number: it.batch_number,
        expiry_date: it.expiry_date,
      });
      total += it.quantity * it.unit_price;
    }
    await trx('supply_order').where({ order_id: orderId }).update({ total_cost: total });

    const created = await trx('supply_order').where({ order_id: orderId }).first();
    created.items = await trx('supply_item').where({ order_id: orderId }).orderBy('product_id');

    await trx.commit();
    return created;
  } catch (err) {
    try { await trx.rollback(); } catch (e) { /* already rolled back */ }
    if (err.code === '23505') throw httpError(409, 'Накладна з таким номером уже існує або товар повторюється в позиціях.');
    if (err.code === '23503') throw httpError(400, 'Посилання на неіснуючий запис (комірка, товар або постачальник).');
    throw err;
  }
}

module.exports = { receiveOrder, createOrderWithItems, cancelOrder };
