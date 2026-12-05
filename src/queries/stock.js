const { containsPattern } = require('./likePattern');

function getStockList(db, q = '') {
  const query = db('inventory_stock as st')
    .join('product as p', 'p.product_id', 'st.product_id')
    .join('warehouse_location as l', 'l.location_id', 'st.location_id')
    .select('p.sku_code', 'p.name', 'l.location_code', 'st.quantity')
    .where('st.quantity', '>', 0)
    .orderBy('p.sku_code')
    .orderBy('l.location_code');
  if (q) query.where((b) => b.where('p.sku_code', 'ilike', containsPattern(q)).orWhere('p.name', 'ilike', containsPattern(q)).orWhere('l.location_code', 'ilike', containsPattern(q)));
  return query;
}

module.exports = { getStockList };
