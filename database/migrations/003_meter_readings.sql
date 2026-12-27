-- Optional loom meter readings, kept from the original LoomBook entry form.
ALTER TABLE production ADD COLUMN start_mm INTEGER CHECK (start_mm IS NULL OR start_mm >= 0);
ALTER TABLE production ADD COLUMN end_mm INTEGER CHECK (end_mm IS NULL OR end_mm >= 0);
