const { validateCreateOrderWithItems, validateOrderForm, validateOrderItemInput } = require('../../src/validators/orderValidator');

const failure = (fn) => {
  try {
    fn();
  } catch (err) {
    return err;
  }
  return null;
};

describe('orderValidator: вхідні дані (unit)', () => {
  const item = { product_id: 1, location_id: 2, quantity: 3, unit_price: 10.5, batch_number: 'B' };
  const payload = (overrides) => ({ order_number: 'ORD-1', supplier_id: 1, items: [item], ...overrides });

  test.each([
    ['null-позиція', { items: [null] }],
    ['items рядок', { items: 'abc' }],
    ['items об’єкт', { items: {} }],
    ['id поза int4', { items: [{ ...item, product_id: 2147483648 }] }],
    ['булева кількість', { items: [{ ...item, quantity: true }] }],
    ['масив як id', { items: [{ ...item, location_id: [2] }] }],
    ['ціна поза NUMERIC(10,2)', { items: [{ ...item, unit_price: 100000000 }] }],
    ['сума поза NUMERIC(10,2)', { items: [{ ...item, quantity: 2147483647, unit_price: 1 }] }],
    ['дата придатності неіснуюча', { items: [{ ...item, expiry_date: '2026-02-30' }] }],
    ['задовгий номер', { order_number: 'N'.repeat(51) }],
    ['задовга партія', { items: [{ ...item, batch_number: 'B'.repeat(51) }] }],
    ['номер не рядок', { order_number: ['A'] }],
    ['supplier_id нецілий', { supplier_id: 1.5 }],
  ])('відхиляє: %s', (_, overrides) => {
    expect(failure(() => validateCreateOrderWithItems(payload(overrides)))).toMatchObject({ status: 400 });
  });

  test('приймає коректну дату придатності та порожню партію як BATCH', () => {
    const out = validateCreateOrderWithItems(payload({ items: [{ ...item, batch_number: '', expiry_date: '2030-01-31' }] }));
    expect(out.items[0]).toMatchObject({ batch_number: 'BATCH', expiry_date: '2030-01-31', unit_price: 10.5 });
  });

  test('validateOrderForm нормалізує номер і постачальника, дата необов’язкова', () => {
    const out = validateOrderForm({ order_number: ' A-1 ', supplier_id: '2' });
    expect(out).toMatchObject({ order_number: 'A-1', supplier_id: 2 });
    expect(out.supply_date).toBeInstanceOf(Date);
  });

  test('validateOrderForm відхиляє неіснуючу дату', () => {
    expect(failure(() => validateOrderForm({ order_number: 'A', supplier_id: '2', supply_date: '2026-13-01' }))).toMatchObject({ status: 400 });
  });

  test('validateOrderItemInput вимагає партію і повертає числа', () => {
    expect(failure(() => validateOrderItemInput({ product_id: '1', location_id: '2', quantity: '3', unit_price: '4' }))).toMatchObject({ status: 400 });
    expect(validateOrderItemInput({ product_id: '1', location_id: '2', quantity: '3', unit_price: '4.5', batch_number: 'B' })).toMatchObject({
      product_id: 1, location_id: 2, quantity: 3, unit_price: 4.5, batch_number: 'B', expiry_date: null,
    });
  });
});
