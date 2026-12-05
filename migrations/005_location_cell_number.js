const fs = require('fs');
const path = require('path');

exports.up = async function (knex) {
  const sql = fs.readFileSync(path.join(__dirname, '005_location_cell_number.sql'), 'utf8');
  await knex.raw(sql);
};

exports.down = async function (knex) {
  await knex.raw(`
    ALTER TABLE warehouse_location DROP CONSTRAINT IF EXISTS uk_zone_shelf_cell;
    ALTER TABLE warehouse_location DROP COLUMN IF EXISTS cell_number;
    ALTER TABLE warehouse_location ADD CONSTRAINT uk_zone_shelf UNIQUE (zone, shelf_number);
  `);
};
