const { validateSupplier, validateSupplierVersion } = require('../../src/validators/supplierValidator');

const failure = (fn) => {
  try {
    fn();
  } catch (err) {
    return err;
  }
  return null;
};

describe('supplierValidator (unit)', () => {
  const valid = { company_name: ' Компанія ', contact_person: 'Контакт', phone: '+380000000000', email: 'a@b.ua', address: 'Адреса' };

  test('нормалізує поля', () => {
    expect(validateSupplier(valid)).toEqual({ ...valid, company_name: 'Компанія' });
  });

  test('відхиляє відсутні, порожні та нетекстові поля', () => {
    expect(failure(() => validateSupplier({ ...valid, company_name: undefined }))).toMatchObject({ status: 400, message: 'Поле «Компанія» обов’язкове.' });
    expect(failure(() => validateSupplier({ ...valid, email: '  ' }))).toMatchObject({ status: 400 });
    expect(failure(() => validateSupplier({ ...valid, address: ['A'] }))).toMatchObject({ status: 400 });
    expect(failure(() => validateSupplier(null))).toMatchObject({ status: 400 });
  });

  test('відхиляє задовгі поля і телефон без плюса', () => {
    expect(failure(() => validateSupplier({ ...valid, address: 'A'.repeat(256) }))).toMatchObject({ status: 400, message: 'Поле «Адреса» не може бути довшим за 255 символів.' });
    expect(failure(() => validateSupplier({ ...valid, phone: '380' }))).toMatchObject({ status: 400, message: 'Телефон має починатися з +' });
  });

  test('validateSupplierVersion приймає додатне int4 і відхиляє решту', () => {
    expect(validateSupplierVersion('3')).toBe(3);
    expect(validateSupplierVersion(2)).toBe(2);
    for (const value of [undefined, '', '0', 'abc', '1.5', '2147483648', ['1']]) {
      expect(failure(() => validateSupplierVersion(value))).toMatchObject({ status: 400 });
    }
  });
});
