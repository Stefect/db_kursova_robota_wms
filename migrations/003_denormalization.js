exports.up = async function (knex) {
  await knex.raw(`
    CREATE MATERIALIZED VIEW IF NOT EXISTS mv_product_stock_summary AS
    SELECT
      p.product_id,
      p.sku_code,
      p.name,
      COALESCE(SUM(st.quantity), 0)::int AS total_qty,
      COUNT(DISTINCT st.location_id)::int AS locations_cnt
    FROM product p
    LEFT JOIN inventory_stock st ON st.product_id = p.product_id
    GROUP BY p.product_id, p.sku_code, p.name;
  `);
  await knex.raw('CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_product_stock_summary_pk ON mv_product_stock_summary (product_id);');
  await knex.raw('CREATE INDEX IF NOT EXISTS idx_mv_product_stock_summary_qty ON mv_product_stock_summary (total_qty DESC);');
};

exports.down = async function (knex) {
  await knex.raw('DROP MATERIALIZED VIEW IF EXISTS mv_product_stock_summary;');
};