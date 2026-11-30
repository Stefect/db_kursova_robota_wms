const { validateCreateOrderWithItems } = require('../../src/validators/orderValidator');

describe('orderValidator (unit)', () => {
  const valid = {
    order_number: 'ORD-1',
    supplier_id: 1,
    items: [{ product_id: 1, location_id: 2, quantity: 3, unit_price: 10.5, batch_number: 'B' }],
  };

  test('приймає валідні дані', () => {
    const out = validateCreateOrderWithItems(valid);
    expect(out.order_number).toBe('ORD-1');
    expect(out.supplier_id).toBe(1);
    expect(out.items[0].quantity).toBe(3);
  });

  test('відхиляє порожній номер', () => {
    expect(() => validateCreateOrderWithItems({ ...valid, order_number: '' })).toThrow();
  });

  test('відхиляє порожній список позицій', () => {
    expect(() => validateCreateOrderWithItems({ ...valid, items: [] })).toThrow();
  });

  test('відхиляє від’ємну кількість', () => {
    const bad = { ...valid, items: [{ ...valid.items[0], quantity: -1 }] };
    expect(() => validateCreateOrderWithItems(bad)).toThrow();
  });

  test('відхиляє нецілу кількість', () => {
    const bad = { ...valid, items: [{ ...valid.items[0], quantity: 2.5 }] };
    expect(() => validateCreateOrderWithItems(bad)).toThrow();
  });

  test('відхиляє від’ємну ціну', () => {
    const bad = { ...valid, items: [{ ...valid.items[0], unit_price: -1 }] };
    expect(() => validateCreateOrderWithItems(bad)).toThrow();
  });
});