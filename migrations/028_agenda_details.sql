CREATE TABLE appointment_detail (
  company_id INTEGER NOT NULL,
  appointment_id INTEGER NOT NULL,
  item TEXT NOT NULL DEFAULT '',
  complaint TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  product_id INTEGER,
  origin_id INTEGER,
  dose_id INTEGER,
  PRIMARY KEY(company_id,appointment_id),
  FOREIGN KEY(company_id,appointment_id) REFERENCES appointments(company_id,id),
  FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id),
  FOREIGN KEY(company_id,origin_id) REFERENCES appointments(company_id,id),
  UNIQUE(company_id,dose_id)
) STRICT;
CREATE INDEX appointment_detail_origin ON appointment_detail(company_id,origin_id);
CREATE TABLE appointment_preferences (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id),
  return_limit INTEGER NOT NULL CHECK(return_limit IN (1,2))
) STRICT;
