const { db } = require('../db');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// Оновлення комірки з песимістичним блокуванням: нова місткість не може бути меншою за поточний залишок
async function updateLocation(locationId, { location_code, zone, shelf_number, max_capacity }) {
  const code = String(location_code || '').trim();
  const zoneName = String(zone || '').trim();
  const shelf = String(shelf_number || '').trim();
  const capacity = Number(max_capacity);
  if (!code || !zoneName || !shelf) throw httpError(400, 'Код, зона і стелаж обов’язкові.');
  if (!Number.isInteger(capacity) || capacity <= 0) throw httpError(400, 'Місткість має бути цілим числом > 0.');

  try {
    return await db.transaction(async (trx) => {
      const location = await trx('warehouse_location').where({ location_id: locationId }).forUpdate().first();
      if (!location) throw httpError(404, 'Комірку не знайдено.');

      const usedRow = await trx('inventory_stock').where({ location_id: locationId }).sum('quantity as used').first();
      const used = Number(usedRow?.used || 0);
      if (capacity < used) throw httpError(409, `Місткість не може бути меншою за поточний залишок (${used}).`);

      const [updated] = await trx('warehouse_location')
        .where({ location_id: locationId })
        .update({ location_code: code, zone: zoneName, shelf_number: shelf, max_capacity: capacity })
        .returning('*');
      return updated;
    });
  } catch (err) {
    if (err.code === '23505') throw httpError(409, 'Комірка з таким кодом або (зона, стелаж) вже існує');
    throw err;
  }
}

module.exports = { updateLocation };
