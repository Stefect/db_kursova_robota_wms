const { validateMovement } = require('../../src/validators/movementValidator');

const validationError = (callback) => {
  try {
    callback();
    return null;
  } catch (error) {
    return error;
  }
};

describe('movementValidator', () => {
  const validMovement = {
    movement_type: 'write_off',
    product_id: 1,
    from_location_id: 2,
    quantity: 3,
    created_by: 'Operator',
  };

  test('accepts a valid movement and values at the text limits', () => {
    expect(validateMovement({
      ...validMovement,
      reason: 'r'.repeat(255),
      created_by: 'u'.repeat(100),
    })).toBeUndefined();
  });

  test.each([
    ['movement_type', 'unknown'],
    ['product_id', 0],
    ['product_id', 1e20],
    ['from_location_id', null],
    ['quantity', 0],
    ['quantity', 2147483648],
    ['quantity', true],
    ['created_by', '   '],
    ['reason', 'r'.repeat(256)],
    ['created_by', 'u'.repeat(101)],
  ])('rejects invalid %s', (field, value) => {
    expect(validationError(() => validateMovement({ ...validMovement, [field]: value })))
      .toMatchObject({ status: 400 });
  });

  test('rejects an oversized transfer destination ID', () => {
    expect(validationError(() => validateMovement({
      ...validMovement,
      movement_type: 'transfer',
      to_location_id: 1e20,
    }))).toMatchObject({ status: 400 });
  });

  test('requires a destination for transfers', () => {
    expect(validationError(() => validateMovement({ ...validMovement, movement_type: 'transfer' })))
      .toMatchObject({ status: 400 });
  });

  test('accepts a valid transfer', () => {
    expect(validateMovement({
      ...validMovement,
      movement_type: 'transfer',
      to_location_id: 4,
    })).toBeUndefined();
  });
});
