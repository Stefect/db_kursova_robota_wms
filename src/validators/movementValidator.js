const { MAX_INTEGER } = require('../constants');

function validateMovement({ movement_type, product_id, from_location_id, to_location_id, quantity, reason, created_by }) {
  const errors = [];
  const isPositiveInteger = (value) => {
    if (typeof value !== 'number' && typeof value !== 'string') return false;
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 && number <= MAX_INTEGER;
  };
  if (!['transfer', 'write_off'].includes(movement_type)) errors.push('Невідомий тип руху.');
  if (!isPositiveInteger(product_id)) errors.push('Товар обов’язковий.');
  if (!isPositiveInteger(from_location_id)) errors.push('Комірка-відправник обов’язкова.');
  if (movement_type === 'transfer' && !isPositiveInteger(to_location_id)) errors.push('Комірка-отримувач обов’язкова.');
  if (!isPositiveInteger(quantity)) errors.push('Кількість має бути цілим числом > 0.');
  if (typeof created_by !== 'string' || !created_by.trim()) errors.push('Автор обов’язковий.');
  else if ([...created_by.trim()].length > 100) errors.push('Автор не може бути довшим за 100 символів.');
  if (reason != null && typeof reason !== 'string') errors.push('Причина має бути текстом.');
  else if (typeof reason === 'string' && [...reason].length > 255) errors.push('Причина не може бути довшою за 255 символів.');

  if (errors.length) {
    const err = new Error(errors.join(' '));
    err.status = 400;
    throw err;
  }
}

module.exports = { validateMovement };
