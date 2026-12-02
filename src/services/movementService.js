const { db } = require('../db');
const { validateMovement } = require('../validators/movementValidator');

async function createMovement({ movement_type, product_id, from_location_id, to_location_id, quantity, reason, created_by }) {
  validateMovement({ movement_type, product_id, from_location_id, to_location_id, quantity, created_by });
  const pid = Number(product_id);
  const fromId = Number(from_location_id);
  const qty = Number(quantity);
  const toLoc = movement_type === 'transfer' ? Number(to_location_id) : null;

  const trx = await db.transaction();
  try {
    const locationIds = movement_type === 'transfer' ? [fromId, toLoc] : [fromId];
    const orderedIds = [...new Set(locationIds)].sort((a, b) => a - b);
    const locations = new Map();
    for (const locId of orderedIds) {
      const loc = await trx('warehouse_location').where('location_id', locId).forUpdate().first();
      if (loc) locations.set(locId, loc);
    }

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
      const dest = locations.get(toLoc);
      if (dest) {
        const usedRow = await trx('inventory_stock').where('location_id', toLoc).sum('quantity as used').first();
        const used = Number(usedRow?.used || 0);
        if (used + qty > dest.max_capacity) {
          await trx.rollback();
          const err = new Error(`Перевищено місткість комірки-отримувача (завантажено ${used} з ${dest.max_capacity}).`);
          err.status = 400;
          throw err;
        }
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