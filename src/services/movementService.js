const { db } = require('../db');

async function createMovement({ movement_type, product_id, from_location_id, to_location_id, quantity, reason, created_by }) {
  const pid = Number(product_id);
  const fromId = Number(from_location_id);
  const qty = Number(quantity);
  const toLoc = movement_type === 'transfer' ? Number(to_location_id) : null;

  const trx = await db.transaction();
  try {
    // Lock ordering: inventory_stock (source) -> warehouse_location (destination capacity).
    const stockRow = await trx('inventory_stock').where({ product_id: pid, location_id: fromId }).select('quantity').forUpdate().first();
    const available = stockRow ? stockRow.quantity : 0;
    if (available < qty) {
      await trx.rollback();
      const err = new Error(`Недостатній залишок у відправника (доступно ${available}).`);
      err.status = 400;
      throw err;
    }
    if (movement_type === 'transfer' && fromId === toLoc) {
      await trx.rollback();
      const err = new Error('Відправник і отримувач не можуть бути однією коміркою.');
      err.status = 400;
      throw err;
    }
    if (movement_type === 'transfer') {
      const cap = await trx('warehouse_location as wl')
        .where('wl.location_id', toLoc)
        .forUpdate()
        .select('wl.max_capacity', trx.raw('COALESCE((SELECT SUM(quantity) FROM inventory_stock WHERE location_id = ?), 0)::int as used', [toLoc]))
        .first();
      if (cap && cap.used + qty > cap.max_capacity) {
        await trx.rollback();
        const err = new Error(`Перевищено місткість комірки-отримувача (завантажено ${cap.used} з ${cap.max_capacity}).`);
        err.status = 400;
        throw err;
      }
    }

    await trx('inventory_movement').insert({
      movement_type,
      product_id: pid,
      from_location_id: fromId,
      to_location_id: toLoc,
      quantity: qty,
      reason: reason || null,
      created_by: (created_by || '').trim(),
    });

    if (movement_type === 'transfer') {
      await trx('inventory_stock').insert({ product_id: pid, location_id: fromId, quantity: 0 }).onConflict(['product_id', 'location_id']).ignore();
      await trx('inventory_stock').insert({ product_id: pid, location_id: toLoc, quantity: 0 }).onConflict(['product_id', 'location_id']).ignore();
      await trx('inventory_stock').where({ product_id: pid, location_id: fromId }).decrement('quantity', qty);
      await trx('inventory_stock').where({ product_id: pid, location_id: toLoc }).increment('quantity', qty);
    } else {
      await trx('inventory_stock').insert({ product_id: pid, location_id: fromId, quantity: 0 }).onConflict(['product_id', 'location_id']).ignore();
      await trx('inventory_stock').where({ product_id: pid, location_id: fromId }).decrement('quantity', qty);
    }

    await trx.commit();
    try { await db.raw('REFRESH MATERIALIZED VIEW CONCURRENTLY mv_product_stock_summary'); } catch (e) { /* MV may not exist */ }
  } catch (err) {
    try { await trx.rollback(); } catch (e) { /* already rolled back */ }
    throw err;
  }
}

module.exports = { createMovement };