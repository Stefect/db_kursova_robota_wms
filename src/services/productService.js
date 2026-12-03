const { db } = require('../db');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function softDeleteProduct(productId) {
  const id = Number(productId);
  if (!/^[1-9]\d*$/.test(String(productId)) || !Number.isInteger(id) || id > 2147483647) {
    throw httpError(409, 'Товар не знайдено або вже деактивовано.');
  }

  const affected = await db('product')
    .where({ product_id: id })
    .whereNull('deleted_at')
    .update({ deleted_at: db.fn.now() });
  if (affected === 0) throw httpError(409, 'Товар не знайдено або вже деактивовано.');
}

module.exports = { softDeleteProduct };
