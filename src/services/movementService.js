const { db } = require('../db');
const { validateMovement } = require('../validators/movementValidator');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function createMovement({ movement_type, product_id, from_location_id, to_location_id, quantity, reason, created_by }) {
  validateMovement({ movement_type, product_id, from_location_id, to_location_id, quantity, reason, created_by });
  const pid = Number(product_id);
  const fromId = Number(from_location_id);
  const qty = Number(quantity);
  const toLoc = movement_type === 'transfer' ? Number(to_location_id) : null;

  const trx = await db.transaction();
  try {
    const product = await trx('product').where({ product_id: pid }).first();
    if (!product) throw httpError(400, 'Товар не знайдено.');

    const locationIds = movement_type === 'transfer' ? [fromId, toLoc] : [fromId];
    const orderedIds = [...new Set(locationIds)].sort((a, b) => a - b);
    const locations = new Map();
    for (const locId of orderedIds) {
      const loc = await trx('warehouse_location').where('location_id', locId).forUpdate().first();
      if (loc) locations.set(locId, loc);
    }
    if (!locations.has(fromId)) throw httpError(400, 'Комірку-відправника не знайдено.');
    if (toLoc !== null && !locations.has(toLoc)) throw httpError(400, 'Комірку-отримувача не знайдено.');

    const stockRow = await trx('inventory_stock').where({ product_id: pid, location_id: fromId }).select('quantity').forUpdate().first();
    const available = stockRow ? stockRow.quantity : 0;
    if (available < qty) throw httpError(400, `Недостатній залишок у відправника (доступно ${available}).`);
    if (movement_type === 'transfer' && fromId === toLoc) throw httpError(400, 'Відправник і отримувач не можуть бути однією коміркою.');
    if (movement_type === 'transfer') {
      const dest = locations.get(toLoc);
      const usedRow = await trx('inventory_stock').where('location_id', toLoc).sum('quantity as used').first();
      const used = Number(usedRow?.used || 0);
      if (used + qty > dest.max_capacity) {
        throw httpError(400, `Перевищено місткість комірки-отримувача (завантажено ${used} з ${dest.max_capacity}).`);
      }
    }

    const [movement] = await trx('inventory_movement').insert({
      movement_type,
      product_id: pid,
      from_location_id: fromId,
      to_location_id: toLoc,
      quantity: qty,
      reason: reason || null,
      created_by: (created_by || '').trim(),
    }).returning('*');

    if (movement_type === 'transfer') {
      await trx('inventory_stock').insert({ product_id: pid, location_id: fromId, quantity: 0 }).onConflict(['product_id', 'location_id']).ignore();
      await trx('inventory_stock').insert({ product_id: pid, location_id: toLoc, quantity: 0 }).onConflict(['product_id', 'location_id']).ignore();
      await trx('inventory_stock').where({ product_id: pid, location_id: fromId }).decrement('quantity', qty);
      await trx('inventory_stock').where({ product_id: pid, location_id: toLoc }).increment('quantity', qty);
    } else {
      await trx('inventory_stock').insert({ product_id: pid, location_id: fromId, quantity: 0 }).onConflict(['product_id', 'location_id']).ignore();
      await trx('inventory_stock').where({ product_id: pid, location_id: fromId }).decrement('quantity', qty);
    }

    const stocks = await trx('inventory_stock').where({ product_id: pid }).whereIn('location_id', orderedIds).select('location_id', 'quantity');
    const stockAt = (locId) => Number(stocks.find((s) => s.location_id === locId)?.quantity ?? 0);
    const fromLoc = locations.get(fromId);
    const toRow = toLoc === null ? null : locations.get(toLoc);
    const result = {
      movement_id: movement.movement_id,
      movement_type: movement.movement_type,
      quantity: movement.quantity,
      reason: movement.reason,
      movement_date: movement.movement_date,
      created_by: movement.created_by,
      product: { id: product.product_id, sku_code: product.sku_code, name: product.name },
      from_location: { id: fromLoc.location_id, location_code: fromLoc.location_code, stock_after: stockAt(fromId) },
      to_location: toRow && { id: toRow.location_id, location_code: toRow.location_code, stock_after: stockAt(toLoc) },
    };

    await trx.commit();
    try { await db.raw('REFRESH MATERIALIZED VIEW CONCURRENTLY mv_product_stock_summary'); } catch (e) { /* MV may not exist */ }
    return result;
  } catch (err) {
    try { await trx.rollback(); } catch (e) { /* already rolled back */ }
    throw err;
  }
}

module.exports = { createMovement };
