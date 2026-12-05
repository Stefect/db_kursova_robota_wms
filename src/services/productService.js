const { db } = require('../db');
const { httpError } = require('../errors');
const { MAX_INTEGER } = require('../constants');

async function softDeleteProduct(productId) {
  const id = Number(productId);
  if (!/^[1-9]\d*$/.test(String(productId)) || !Number.isInteger(id) || id > MAX_INTEGER) {
    throw httpError(409, 'Товар не знайдено або вже деактивовано.');
  }

  const affected = await db('product')
    .where({ product_id: id })
    .whereNull('deleted_at')
    .update({ deleted_at: db.fn.now() });
  if (affected === 0) throw httpError(409, 'Товар не знайдено або вже деактивовано.');
}

module.exports = { softDeleteProduct };
