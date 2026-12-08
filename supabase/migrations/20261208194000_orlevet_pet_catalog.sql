SET search_path TO orlevet, pg_catalog;

CREATE TABLE pet_service_catalog (
  company_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL,
  sector TEXT NOT NULL CHECK(sector IN ('grooming','boarding')),
  category TEXT NOT NULL CHECK(category IN ('service','extra','package')),
  template TEXT,
  active BIGINT NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  validity BIGINT CHECK(validity BETWEEN 1 AND 730),
  composition TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY(company_id,product_id),
  UNIQUE(company_id,template),
  FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id)
);

CREATE TABLE pet_case_catalog (
  company_id BIGINT NOT NULL,
  case_id BIGINT NOT NULL,
  lines TEXT NOT NULL,
  total BIGINT NOT NULL CHECK(total BETWEEN 0 AND 100000000),
  package_case_id BIGINT,
  package_product_id BIGINT,
  PRIMARY KEY(company_id,case_id),
  FOREIGN KEY(company_id,case_id) REFERENCES care_cases(company_id,id),
  FOREIGN KEY(company_id,package_case_id) REFERENCES care_cases(company_id,id),
  FOREIGN KEY(company_id,package_product_id) REFERENCES products(company_id,id),
  CHECK((package_case_id IS NULL)=(package_product_id IS NULL))
);
CREATE INDEX pet_case_catalog_redemption ON pet_case_catalog(company_id,package_case_id,package_product_id);

CREATE TABLE pet_case_sales (
  company_id BIGINT NOT NULL,
  case_id BIGINT NOT NULL,
  cart_id BIGINT NOT NULL,
  released_at BIGINT,
  PRIMARY KEY(company_id,cart_id),
  FOREIGN KEY(company_id,case_id) REFERENCES care_cases(company_id,id),
  FOREIGN KEY(company_id,cart_id) REFERENCES sales_carts(company_id,id)
);
CREATE UNIQUE INDEX pet_case_sales_current ON pet_case_sales(company_id,case_id) WHERE released_at IS NULL;

ALTER TABLE pet_service_catalog ENABLE ROW LEVEL SECURITY;
CREATE POLICY pet_service_catalog_app ON pet_service_catalog TO orlevet_app USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON pet_service_catalog TO orlevet_app;

ALTER TABLE pet_case_catalog ENABLE ROW LEVEL SECURITY;
CREATE POLICY pet_case_catalog_app ON pet_case_catalog TO orlevet_app USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON pet_case_catalog TO orlevet_app;

ALTER TABLE pet_case_sales ENABLE ROW LEVEL SECURITY;
CREATE POLICY pet_case_sales_app ON pet_case_sales TO orlevet_app USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON pet_case_sales TO orlevet_app;
INSERT INTO migrations VALUES ('orlevet-postgres-v24');
