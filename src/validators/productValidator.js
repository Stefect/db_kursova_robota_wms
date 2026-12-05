const { MAX_INTEGER } = require('../constants');
const units = new Set(['piece', 'kg', 'liter', 'box', 'pallet']);

function validateProduct(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    const err = new Error('Некоректні дані товару.');
    err.status = 400;
    throw err;
  }

  const text = (value, label, maxLength) => {
    if (typeof value !== 'string') {
      errors.push(`${label} обов’язковий.`);
      return '';
    }
    const normalized = value.trim();
    if (!normalized) errors.push(`${label} обов’язковий.`);
    if ([...normalized].length > maxLength) errors.push(`${label} не може бути довшим за ${maxLength} символів.`);
    return normalized;
  };

  const sku_code = text(payload.sku_code, 'Артикул', 50);
  const name = text(payload.name, 'Назва', 100);
  const unit = payload.unit === undefined ? 'piece' : payload.unit;
  if (typeof unit !== 'string' || !units.has(unit)) errors.push('Некоректна одиниця виміру.');
  if (payload.description != null && typeof payload.description !== 'string') errors.push('Некоректний опис товару.');

  const rawMinStock = payload.min_stock_level;
  const minStockText = typeof rawMinStock === 'string' ? rawMinStock.trim() : rawMinStock;
  const missingMinStock = minStockText === undefined || minStockText === null || minStockText === '';
  const min_stock_level = minStockText === undefined || minStockText === null || minStockText === ''
    ? 0
    : Number(minStockText);
  const validIntegerInput = missingMinStock
    || typeof minStockText === 'number'
    || (typeof minStockText === 'string' && /^[+-]?\d+$/.test(minStockText));
  if (!validIntegerInput || !Number.isInteger(min_stock_level) || min_stock_level < 0 || min_stock_level > MAX_INTEGER) {
    errors.push(`Мінімальний залишок має бути цілим числом від 0 до ${MAX_INTEGER}.`);
  }

  if (errors.length) {
    const err = new Error(errors.join(' '));
    err.status = 400;
    throw err;
  }

  return {
    sku_code,
    name,
    description: payload.description || null,
    unit,
    min_stock_level,
  };
}

module.exports = { validateProduct };
