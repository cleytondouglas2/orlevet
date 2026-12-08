SET search_path TO orlevet, pg_catalog;
CREATE TABLE appointment_detail (
  company_id BIGINT NOT NULL,
  appointment_id BIGINT NOT NULL,
  item TEXT NOT NULL DEFAULT '',
  complaint TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  product_id BIGINT,
  origin_id BIGINT,
  dose_id BIGINT,
  PRIMARY KEY(company_id,appointment_id),
  FOREIGN KEY(company_id,appointment_id) REFERENCES appointments(company_id,id),
  FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id),
  FOREIGN KEY(company_id,origin_id) REFERENCES appointments(company_id,id),
  UNIQUE(company_id,dose_id)
);
CREATE INDEX appointment_detail_origin ON appointment_detail(company_id,origin_id);
CREATE TABLE appointment_preferences (
  company_id BIGINT PRIMARY KEY REFERENCES companies(id),
  return_limit BIGINT NOT NULL CHECK(return_limit IN (1,2))
);

ALTER TABLE appointment_detail ENABLE ROW LEVEL SECURITY;
CREATE POLICY appointment_detail_app ON appointment_detail TO orlevet_app USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON appointment_detail TO orlevet_app;

ALTER TABLE appointment_preferences ENABLE ROW LEVEL SECURITY;
CREATE POLICY appointment_preferences_app ON appointment_preferences TO orlevet_app USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON appointment_preferences TO orlevet_app;
