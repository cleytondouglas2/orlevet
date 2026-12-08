ALTER TABLE platform_pix ADD COLUMN cancelled_at INTEGER;
DROP INDEX platform_one_open_pix;
CREATE UNIQUE INDEX platform_one_open_pix ON platform_pix(company_id)
  WHERE status IN ('creating','pending') AND cancelled_at IS NULL;
