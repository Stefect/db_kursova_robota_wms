// Рейтинг постачальників за вартістю отриманих накладних (CTE + віконні функції)
const supplierRankingSql = `
WITH supplier_totals AS (
  SELECT s.supplier_id, s.company_name,
         COUNT(DISTINCT o.order_id)::int AS orders_cnt,
         SUM(si.quantity * si.unit_price) AS total_value
  FROM supplier s
  JOIN supply_order o ON o.supplier_id = s.supplier_id AND o.status = 'received'
  JOIN supply_item si ON si.order_id = o.order_id
  GROUP BY s.supplier_id, s.company_name
)
SELECT company_name, orders_cnt, total_value,
       RANK() OVER (ORDER BY total_value DESC)::int AS rnk,
       ROUND(100.0 * total_value / NULLIF(SUM(total_value) OVER (), 0), 2) AS share_pct
FROM supplier_totals
ORDER BY rnk, company_name`;

async function getSupplierRanking(db) {
  const result = await db.raw(supplierRankingSql);
  return result.rows;
}

module.exports = { getSupplierRanking, supplierRankingSql };
