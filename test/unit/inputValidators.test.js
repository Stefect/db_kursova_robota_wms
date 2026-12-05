const { validateLocation } = require('../../src/validators/locationValidator');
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
    const valid = { location_code: 'A-1', zone: 'A', shelf_number: '1', cell_number: '1', max_capacity: '10' };
    expect(validationError(() => validateLocation({ ...valid, location_code: null }))).toMatchObject({ status: 400 });
    expect(validationError(() => validateLocation({ ...valid, max_capacity: 'invalid' }))).toMatchObject({ status: 400 });
  });

  test('location requires a trimmed cell number of at most 50 characters', () => {
    const valid = { location_code: 'A-1', zone: 'A', shelf_number: '1', max_capacity: '10' };
    expect(validationError(() => validateLocation(valid))).toMatchObject({ status: 400 });
    expect(validationError(() => validateLocation({ ...valid, cell_number: '   ' }))).toMatchObject({ status: 400 });
    expect(validationError(() => validateLocation({ ...valid, cell_number: 'C'.repeat(51) }))).toMatchObject({ status: 400 });
    expect(validateLocation({ ...valid, cell_number: ' 12 ' })).toMatchObject({ cell_number: '12' });
  });
});
