CREATE TABLE products (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, sku TEXT NOT NULL, price INTEGER NOT NULL CHECK(price>0 AND price<=100000000),
  stock INTEGER NOT NULL DEFAULT 0 CHECK(stock>=0 AND stock<=100000000), created_at INTEGER NOT NULL,
  UNIQUE(company_id,id), UNIQUE(company_id,sku)
) STRICT;
CREATE TABLE sales (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, product_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity>0), unit_price INTEGER NOT NULL CHECK(unit_price>0),
  payment TEXT NOT NULL CHECK(payment IN ('Dinheiro','Pix','Cartão')), operation TEXT NOT NULL, created_at INTEGER NOT NULL,
  UNIQUE(company_id,id), UNIQUE(company_id,operation),
  FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id)
) STRICT;
CREATE TABLE stock_movements (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, product_id INTEGER NOT NULL, sale_id INTEGER,
  delta INTEGER NOT NULL CHECK(delta<>0), description TEXT NOT NULL, created_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id),
  FOREIGN KEY(company_id,sale_id) REFERENCES sales(company_id,id), UNIQUE(company_id,sale_id)
) STRICT;
CREATE TABLE cash_movements (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), description TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount<>0), sale_id INTEGER, created_at INTEGER NOT NULL, operation TEXT NOT NULL,
  FOREIGN KEY(company_id,sale_id) REFERENCES sales(company_id,id),
  UNIQUE(company_id,sale_id), UNIQUE(company_id,operation)
) STRICT;
CREATE INDEX sales_company ON sales(company_id,id DESC);
CREATE INDEX stock_movements_company ON stock_movements(company_id,id DESC);
CREATE INDEX cash_movements_company ON cash_movements(company_id,id DESC);
CREATE TABLE operations (
  company_id INTEGER NOT NULL REFERENCES companies(id), token TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY(company_id,token)
) STRICT;
