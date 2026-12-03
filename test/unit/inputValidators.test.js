const { validateLocation } = require('../../src/validators/locationValidator');
const { validateMovement } = require('../../src/validators/movementValidator');
const { validateProduct } = require('../../src/validators/productValidator');

const validationError = (callback) => {
  try {
    callback();
    return null;
  } catch (error) {
    return error;
  }
};

describe('input validators', () => {
  test.each([
    ['reason', 'r'.repeat(256)],
    ['created_by', 'u'.repeat(101)],
  ])('movement rejects an oversized %s', (field, value) => {
    const movement = {
      movement_type: 'write_off',
      product_id: 1,
      from_location_id: 1,
      quantity: 1,
      reason: 'Reason',
      created_by: 'User',
      [field]: value,
    };

    expect(validationError(() => validateMovement(movement))).toMatchObject({ status: 400 });
  });

  test('movement accepts text at the database column limits', () => {
    expect(() => validateMovement({
      movement_type: 'write_off',
      product_id: 1,
      from_location_id: 1,
      quantity: 1,
      reason: 'r'.repeat(255),
      created_by: 'u'.repeat(100),
    })).not.toThrow();
  });

  test('product preserves the default unit and minimum stock', () => {
    expect(validateProduct({ sku_code: 'SKU-1', name: 'Product' })).toMatchObject({
      unit: 'piece',
      min_stock_level: 0,
    });
  });

  test('product rejects a missing name and invalid minimum stock', () => {
    const valid = { sku_code: 'SKU-1', name: 'Product', unit: 'piece' };
    expect(validationError(() => validateProduct({ ...valid, name: '' }))).toMatchObject({ status: 400 });
    expect(validationError(() => validateProduct({ ...valid, min_stock_level: '1.5' }))).toMatchObject({ status: 400 });
  });

  test('location rejects malformed fields and capacity', () => {
    const valid = { location_code: 'A-1', zone: 'A', shelf_number: '1', max_capacity: '10' };
    expect(validationError(() => validateLocation({ ...valid, location_code: null }))).toMatchObject({ status: 400 });
    expect(validationError(() => validateLocation({ ...valid, max_capacity: 'invalid' }))).toMatchObject({ status: 400 });
  });
});
