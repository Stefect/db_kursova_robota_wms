const productStockRankingSql = `
SELECT p.sku_code, p.name,
       COALESCE(SUM(st.quantity), 0)::int AS total_qty,
       DENSE_RANK() OVER (ORDER BY COALESCE(SUM(st.quantity), 0) DESC)::int AS rnk
FROM product p
LEFT JOIN inventory_stock st ON st.product_id = p.product_id AND st.quantity > 0
WHERE p.deleted_at IS NULL
GROUP BY p.product_id, p.sku_code, p.name
ORDER BY rnk, p.sku_code`;

async function getProductStockRanking(db) {
  const result = await db.raw(productStockRankingSql);
  return result.rows;
}

module.exports = { getProductStockRanking, productStockRankingSql };
