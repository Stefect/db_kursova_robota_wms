const { containsPattern } = require('./likePattern');

function getMovementList(db, q = '', movementType = '') {
  const query = db('inventory_movement as m')
    .join('product as p', 'p.product_id', 'm.product_id')
    .join('warehouse_location as fl', 'fl.location_id', 'm.from_location_id')
    .leftJoin('warehouse_location as tl', 'tl.location_id', 'm.to_location_id')
    .select('m.movement_id', 'm.movement_type', 'p.sku_code', 'fl.location_code as from_loc', 'tl.location_code as to_loc', 'm.quantity', 'm.reason', 'm.movement_date', 'm.created_by')
    .orderBy('m.movement_date', 'desc')
    .orderBy('m.movement_id', 'desc');
  if (q) query.where((b) => b.where('p.sku_code', 'ilike', containsPattern(q)).orWhere('m.created_by', 'ilike', containsPattern(q)).orWhere('m.reason', 'ilike', containsPattern(q)));
  if (movementType) query.where('m.movement_type', movementType);
  return query;
}

module.exports = { getMovementList };
