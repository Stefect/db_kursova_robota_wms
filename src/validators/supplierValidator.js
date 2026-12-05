const { MAX_INTEGER } = require('../constants');

const fields = [
  { key: 'company_name', label: 'Компанія', maxLength: 100 },
  { key: 'contact_person', label: 'Контактна особа', maxLength: 100 },
  { key: 'phone', label: 'Телефон', maxLength: 20 },
  { key: 'email', label: 'Email', maxLength: 100 },
  { key: 'address', label: 'Адреса', maxLength: 255 },
];

function validateSupplier(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    const err = new Error('Некоректні дані постачальника.');
    err.status = 400;
    throw err;
  }

  const errors = [];
  const values = Object.fromEntries(fields.map(({ key, label, maxLength }) => {
    const value = payload[key];
    if (typeof value !== 'string' || !value.trim()) {
      errors.push(`Поле «${label}» обов’язкове.`);
      return [key, ''];
    }
    const normalized = value.trim();
    if ([...normalized].length > maxLength) errors.push(`Поле «${label}» не може бути довшим за ${maxLength} символів.`);
    return [key, normalized];
  }));

  if (values.phone && !values.phone.startsWith('+')) errors.push('Телефон має починатися з +');

  if (errors.length) {
    const err = new Error(errors.join(' '));
    err.status = 400;
    throw err;
  }

  return values;
}

function validateSupplierVersion(value) {
  const version = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(version) || version < 1 || version > MAX_INTEGER) {
    const err = new Error('Версія запису має бути цілим числом.');
    err.status = 400;
    throw err;
  }
  return version;
}

module.exports = { validateSupplier, validateSupplierVersion };
