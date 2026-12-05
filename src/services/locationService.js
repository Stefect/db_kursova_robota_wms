const { db } = require('../db');
const { validateLocation } = require('../validators/locationValidator');
const { httpError } = require('../errors');
const { MAX_INTEGER } = require('../constants');

function getLocationId(locationId) {
  const id = Number(locationId);
  if (!/^[1-9]\d*$/.test(String(locationId)) || !Number.isInteger(id) || id > MAX_INTEGER) {
    throw httpError(404, 'Комірку не знайдено.');
  }
  return id;
}

async function createLocation(payload) {
  const location = validateLocation(payload);
  try {
    await db('warehouse_location').insert(location);
  } catch (err) {
    if (err.code === '23505') throw httpError(400, 'Комірка з таким кодом або адресою (зона, стелаж, комірка) вже існує');
    if (err.code === '23514') throw httpError(400, 'Місткість має бути > 0');
    throw err;
  }
}

async function deleteLocation(locationId) {
  const id = getLocationId(locationId);
  try {
    return await db('warehouse_location').where({ location_id: id }).del();
  } catch (err) {
    if (err.code === '23503') throw httpError(400, 'Неможливо видалити: є пов\'язані залишки/рухи/позиції.');
    throw err;
  }
}

// Оновлення комірки з песимістичним блокуванням: нова місткість не може бути меншою за поточний залишок
async function updateLocation(locationId, payload) {
  const id = getLocationId(locationId);
  const location = validateLocation(payload);

  try {
    return await db.transaction(async (trx) => {
      const current = await trx('warehouse_location').where({ location_id: id }).forUpdate().first();
      if (!current) throw httpError(404, 'Комірку не знайдено.');

      const usedRow = await trx('inventory_stock').where({ location_id: id }).sum('quantity as used').first();
      const used = Number(usedRow?.used || 0);
      if (location.max_capacity < used) throw httpError(409, `Місткість не може бути меншою за поточний залишок (${used}).`);

      const [updated] = await trx('warehouse_location')
        .where({ location_id: id })
        .update(location)
        .returning('*');
      return updated;
    });
  } catch (err) {
    if (err.code === '23505') throw httpError(409, 'Комірка з таким кодом або адресою (зона, стелаж, комірка) вже існує');
    throw err;
  }
}

module.exports = { createLocation, deleteLocation, updateLocation };
