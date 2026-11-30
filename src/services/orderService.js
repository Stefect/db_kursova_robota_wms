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

module.exports = { receiveOrder };