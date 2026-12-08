SET LOCAL search_path TO orlevet, pg_catalog;

ALTER TABLE platform_pix ADD COLUMN cancelled_at BIGINT;
DROP INDEX platform_one_open_pix;
CREATE UNIQUE INDEX platform_one_open_pix ON platform_pix(company_id)
  WHERE status IN ('creating','pending') AND cancelled_at IS NULL;
GRANT UPDATE (cancelled_at) ON platform_pix TO orlevet_app;
INSERT INTO migrations VALUES ('orlevet-postgres-v15');
