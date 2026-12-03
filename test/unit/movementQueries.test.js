const knex = require('knex');
const { getMovementList } = require('../../src/queries/movements');

describe('getMovementList', () => {
  const db = knex({ client: 'pg' });

  afterAll(() => db.destroy());

  test('sorts newest movements first with a stable id tie-breaker', () => {
    const { sql } = getMovementList(db).toSQL();

    expect(sql).toContain('order by "m"."movement_date" desc, "m"."movement_id" desc');
  });

  test('applies the selected movement type', () => {
    const { sql, bindings } = getMovementList(db, '', 'transfer').toSQL();

    expect(sql).toContain('where "m"."movement_type" = ?');
    expect(bindings).toContain('transfer');
  });
});
