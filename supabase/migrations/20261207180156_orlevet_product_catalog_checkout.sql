SET LOCAL search_path TO orlevet, pg_catalog;

ALTER TABLE products ADD COLUMN gtin TEXT;
CREATE UNIQUE INDEX products_gtin ON products(company_id,ltrim(gtin,'0')) WHERE gtin IS NOT NULL;
ALTER TABLE sales_carts ADD COLUMN cash_received BIGINT
  CHECK(cash_received IS NULL OR (closed_at IS NOT NULL AND payment='Dinheiro' AND cash_received>=amount));
INSERT INTO migrations VALUES ('orlevet-postgres-v3');
