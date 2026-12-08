CREATE TABLE pet_service_catalog (
  company_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  sector TEXT NOT NULL CHECK(sector IN ('grooming','boarding')),
  category TEXT NOT NULL CHECK(category IN ('service','extra','package')),
  template TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  validity INTEGER CHECK(validity BETWEEN 1 AND 730),
  composition TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY(company_id,product_id),
  UNIQUE(company_id,template),
  FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id)
) STRICT;

CREATE TABLE pet_case_catalog (
  company_id INTEGER NOT NULL,
  case_id INTEGER NOT NULL,
  lines TEXT NOT NULL,
  total INTEGER NOT NULL CHECK(total BETWEEN 0 AND 100000000),
  package_case_id INTEGER,
  package_product_id INTEGER,
  PRIMARY KEY(company_id,case_id),
  FOREIGN KEY(company_id,case_id) REFERENCES care_cases(company_id,id),
  FOREIGN KEY(company_id,package_case_id) REFERENCES care_cases(company_id,id),
  FOREIGN KEY(company_id,package_product_id) REFERENCES products(company_id,id),
  CHECK((package_case_id IS NULL)=(package_product_id IS NULL))
) STRICT;
CREATE INDEX pet_case_catalog_redemption ON pet_case_catalog(company_id,package_case_id,package_product_id);

CREATE TABLE pet_case_sales (
  company_id INTEGER NOT NULL,
  case_id INTEGER NOT NULL,
  cart_id INTEGER NOT NULL,
  released_at INTEGER,
  PRIMARY KEY(company_id,cart_id),
  FOREIGN KEY(company_id,case_id) REFERENCES care_cases(company_id,id),
  FOREIGN KEY(company_id,cart_id) REFERENCES sales_carts(company_id,id)
) STRICT;
CREATE UNIQUE INDEX pet_case_sales_current ON pet_case_sales(company_id,case_id) WHERE released_at IS NULL;
