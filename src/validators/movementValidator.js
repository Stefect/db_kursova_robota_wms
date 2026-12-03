function validateMovement({ movement_type, product_id, from_location_id, to_location_id, quantity, reason, created_by }) {
  const errors = [];
  const isId = (v) => Number.isInteger(Number(v)) && Number(v) > 0;
  if (!['transfer', 'write_off'].includes(movement_type)) errors.push('Невідомий тип руху.');
  if (!isId(product_id)) errors.push('Товар обов’язковий.');
  if (!isId(from_location_id)) errors.push('Комірка-відправник обов’язкова.');
  if (movement_type === 'transfer' && !isId(to_location_id)) errors.push('Комірка-отримувач обов’язкова.');
  if (!isId(quantity)) errors.push('Кількість має бути цілим числом > 0.');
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
