const { MAX_INTEGER } = require('../constants');
const MAX_MONEY_CENTS = 9999999999;
const INTEGER_TEXT = /^\s*[+-]?\d+\s*$/;
const MONEY_TEXT = /^\s*\d+(\.\d+)?\s*$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/;

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

const throwIfErrors = (errors) => {
  if (errors.length) throw badRequest(errors.join(' '));
};

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const toPositiveInt4 = (value) => {
  let number = null;
  if (typeof value === 'number') number = value;
  else if (typeof value === 'string' && INTEGER_TEXT.test(value)) number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= MAX_INTEGER ? number : null;
};

const toMoneyCents = (value) => {
  let number = null;
  if (typeof value === 'number') number = value;
  else if (typeof value === 'string' && MONEY_TEXT.test(value)) number = Number(value);
  if (!Number.isFinite(number) || number < 0) return null;
  const cents = Math.round(number * 100);
  return cents <= MAX_MONEY_CENTS ? cents : null;
};

const isCalendarDate = (value) => {
  const match = DATE_TIME.exec(value);
  if (!match) return false;
  const [year, month, day, hour, minute, second] = match.slice(1).map((part) => Number(part ?? 0));
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return hour < 24 && minute < 60 && second < 60
    && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

const isBlank = (value) => value === undefined || value === null || value === '';

const orderNumber = (value, errors) => {
  if (typeof value !== 'string' || !value.trim()) {
    errors.push('Номер накладної обов’язковий.');
    return null;
  }
  const normalized = value.trim();
  if ([...normalized].length > 50) errors.push('Номер накладної не може бути довшим за 50 символів.');
  return normalized;
};

const supplierId = (value, errors) => {
  const id = toPositiveInt4(value);
  if (id === null) errors.push('Постачальник має бути коректним ідентифікатором.');
  return id;
};

const validateItem = (item, prefix, errors, defaultBatch) => {
  if (!isPlainObject(item)) {
    errors.push(`${prefix}некоректні дані позиції.`);
    return null;
  }
  const product_id = toPositiveInt4(item.product_id);
  const location_id = toPositiveInt4(item.location_id);
  const quantity = toPositiveInt4(item.quantity);
  const cents = toMoneyCents(item.unit_price);
  const batchValue = isBlank(item.batch_number) ? defaultBatch : item.batch_number;
  const batch_number = typeof batchValue === 'string' ? batchValue.trim() : '';
  const expiry_date = isBlank(item.expiry_date) ? null : item.expiry_date;
  const expiryValid = expiry_date === null
    || (typeof expiry_date === 'string' && !expiry_date.includes('T') && isCalendarDate(expiry_date));

  if (product_id === null) errors.push(`${prefix}Товар має бути коректним ідентифікатором.`);
  if (location_id === null) errors.push(`${prefix}Комірка має бути коректним ідентифікатором.`);
  if (quantity === null) errors.push(`${prefix}Кількість має бути цілим числом від 1 до ${MAX_INTEGER}.`);
  if (cents === null) errors.push(`${prefix}Ціна має бути числом від 0 до 99999999.99.`);
  if (!batch_number || [...batch_number].length > 50) errors.push(`${prefix}Партія обов’язкова і не може бути довшою за 50 символів.`);
  if (!expiryValid) errors.push(`${prefix}Термін придатності має бути датою у форматі РРРР-ММ-ДД.`);

  return {
    product_id,
    location_id,
    quantity,
    unit_price: cents === null ? null : cents / 100,
    batch_number,
    expiry_date,
  };
};

function validateCreateOrderWithItems(payload) {
  if (!isPlainObject(payload)) throw badRequest('Некоректний запит.');
  const errors = [];
  const order_number = orderNumber(payload.order_number, errors);
  const supplier_id = supplierId(payload.supplier_id, errors);

  if (!Array.isArray(payload.items) || payload.items.length === 0) errors.push('Потрібна хоча б одна позиція.');
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items = rawItems.map((item, idx) => validateItem(item, `Позиція ${idx + 1}: `, errors, 'BATCH'));

  const totalCents = Math.round(items.reduce((sum, it) => sum + (it && it.quantity && it.unit_price !== null ? it.quantity * it.unit_price : 0), 0) * 100);
  if (totalCents > MAX_MONEY_CENTS) errors.push('Сума накладної не може перевищувати 99999999.99.');

  throwIfErrors(errors);
  return { order_number, supplier_id, items };
}

function validateOrderForm(payload) {
  const body = isPlainObject(payload) ? payload : {};
  const errors = [];
  const order_number = orderNumber(body.order_number, errors);
  const supplier_id = supplierId(body.supplier_id, errors);
  const hasDate = !isBlank(body.supply_date);
  if (hasDate && !(typeof body.supply_date === 'string' && isCalendarDate(body.supply_date))) {
    errors.push('Дата постачання має бути коректною датою.');
  }
  throwIfErrors(errors);
  return { order_number, supplier_id, supply_date: hasDate ? new Date(body.supply_date) : new Date() };
}

function validateOrderItemInput(payload) {
  const errors = [];
  const item = validateItem(payload, '', errors, undefined);
  throwIfErrors(errors);
  return item;
}

module.exports = { validateCreateOrderWithItems, validateOrderForm, validateOrderItemInput };
