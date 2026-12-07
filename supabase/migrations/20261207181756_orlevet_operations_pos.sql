SET LOCAL search_path TO orlevet, pg_catalog;

ALTER TABLE products ADD COLUMN item_type TEXT NOT NULL DEFAULT 'goods'
  CHECK(item_type IN ('goods','service') AND (item_type='goods' OR (stock=0 AND gtin IS NULL)));

ALTER TABLE sales_carts ADD COLUMN cancelled_at BIGINT CHECK(cancelled_at IS NULL OR closed_at IS NULL);
DROP INDEX sales_cart_one_open;
CREATE UNIQUE INDEX sales_cart_one_open ON sales_carts(company_id,operator_id)
  WHERE closed_at IS NULL AND cancelled_at IS NULL;

CREATE UNIQUE INDEX appointments_company_id ON appointments(company_id,id);
ALTER TABLE appointments ADD COLUMN billing_ready INTEGER NOT NULL DEFAULT 0 CHECK(billing_ready IN (0,1));
CREATE TABLE appointment_sales (
  company_id INTEGER NOT NULL, cart_id INTEGER NOT NULL, appointment_id INTEGER NOT NULL, released_at BIGINT,
  PRIMARY KEY(company_id,cart_id),
  FOREIGN KEY(company_id,cart_id) REFERENCES sales_carts(company_id,id),
  FOREIGN KEY(company_id,appointment_id) REFERENCES appointments(company_id,id)
);
CREATE UNIQUE INDEX appointment_sale_once ON appointment_sales(company_id,appointment_id) WHERE released_at IS NULL;
GRANT SELECT, INSERT, UPDATE ON appointment_sales TO orlevet_app;
INSERT INTO migrations VALUES ('orlevet-postgres-v4');
