ALTER TABLE warehouse_location ADD COLUMN cell_number VARCHAR(50) NOT NULL DEFAULT '1';

ALTER TABLE warehouse_location DROP CONSTRAINT uk_zone_shelf;
ALTER TABLE warehouse_location ADD CONSTRAINT uk_zone_shelf_cell UNIQUE (zone, shelf_number, cell_number);
