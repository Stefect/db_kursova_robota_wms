const { MAX_INTEGER } = require('../constants');

function validateLocation(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    const err = new Error('Некоректні дані комірки.');
    err.status = 400;
    throw err;
  }

  const text = (value, label) => {
    if (typeof value !== 'string') {
      errors.push(`${label} обов’язкові.`);
      return '';
    }
    const normalized = value.trim();
    if (!normalized) errors.push(`${label} обов’язкові.`);
    if ([...normalized].length > 50) errors.push(`${label} не можуть бути довшими за 50 символів.`);
    return normalized;
  };

  const location_code = text(payload.location_code, 'Код комірки');
  const zone = text(payload.zone, 'Зона');
  const shelf_number = text(payload.shelf_number, 'Стелаж');
  const cell_number = text(payload.cell_number, 'Комірка');
  const rawCapacity = typeof payload.max_capacity === 'string' ? payload.max_capacity.trim() : payload.max_capacity;
  const max_capacity = Number(rawCapacity);
  const validIntegerInput = typeof rawCapacity === 'number'
    || (typeof rawCapacity === 'string' && /^[+-]?\d+$/.test(rawCapacity));
  if (!validIntegerInput || !Number.isInteger(max_capacity) || max_capacity <= 0 || max_capacity > MAX_INTEGER) {
    errors.push(`Місткість має бути цілим числом від 1 до ${MAX_INTEGER}.`);
  }

  if (errors.length) {
    const err = new Error(errors.join(' '));
    err.status = 400;
    throw err;
  }

  return { location_code, zone, shelf_number, cell_number, max_capacity };
}

module.exports = { validateLocation };
