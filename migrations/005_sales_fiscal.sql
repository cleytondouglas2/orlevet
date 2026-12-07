CREATE TABLE sales_reviewers (
  company_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY(company_id,user_id),
  FOREIGN KEY(company_id,user_id) REFERENCES members(company_id,user_id)
) STRICT;
CREATE TABLE sales_preferences (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id), pdv_name TEXT NOT NULL
) STRICT;
CREATE TABLE sales_carts (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id),
  operator_id INTEGER NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL,
  closed_at INTEGER, payment TEXT CHECK(payment IN ('Dinheiro','Pix','Cartão')),
  payment_code TEXT CHECK(payment_code IN ('01','03','04','17','20')),
  amount INTEGER CHECK(amount>0), UNIQUE(company_id,id)
) STRICT;
CREATE UNIQUE INDEX sales_cart_one_open ON sales_carts(company_id,operator_id) WHERE closed_at IS NULL;
CREATE INDEX sales_cart_history ON sales_carts(company_id,closed_at DESC);
CREATE TABLE sales_cart_items (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, cart_id INTEGER NOT NULL, product_id INTEGER NOT NULL,
  label TEXT NOT NULL, sku TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 100000),
  unit_price INTEGER NOT NULL CHECK(unit_price>0), removed_at INTEGER,
  UNIQUE(company_id,id),
  FOREIGN KEY(company_id,cart_id) REFERENCES sales_carts(company_id,id),
  FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id)
) STRICT;
CREATE UNIQUE INDEX sales_cart_item_active ON sales_cart_items(company_id,cart_id,product_id) WHERE removed_at IS NULL;
CREATE TABLE sales_discounts (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, item_id INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>0), reason TEXT NOT NULL,
  requested_by INTEGER NOT NULL REFERENCES users(id), requested_at INTEGER NOT NULL,
  decision TEXT CHECK(decision IN ('approved','rejected')),
  reviewed_by INTEGER REFERENCES users(id), reviewed_at INTEGER,
  FOREIGN KEY(company_id,item_id) REFERENCES sales_cart_items(company_id,id)
) STRICT;
CREATE UNIQUE INDEX sales_discount_pending ON sales_discounts(company_id,item_id) WHERE decision IS NULL;
CREATE INDEX sales_discount_history ON sales_discounts(company_id,item_id,id DESC);
ALTER TABLE sales ADD COLUMN cart_id INTEGER REFERENCES sales_carts(id);
ALTER TABLE sales ADD COLUMN discount INTEGER NOT NULL DEFAULT 0 CHECK(discount>=0);
CREATE INDEX sales_by_cart ON sales(company_id,cart_id);
CREATE TABLE fiscal_settings (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id),
  profile TEXT NOT NULL, secrets TEXT NOT NULL, synced_at INTEGER, updated_at INTEGER NOT NULL
) STRICT;
CREATE TABLE fiscal_products (
  company_id INTEGER NOT NULL, product_id INTEGER NOT NULL, profile TEXT NOT NULL,
  PRIMARY KEY(company_id,product_id), FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id)
) STRICT;
CREATE TABLE fiscal_documents (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, cart_id INTEGER NOT NULL,
  model TEXT NOT NULL CHECK(model IN ('nfe','nfce')),
  environment TEXT NOT NULL CHECK(environment IN ('homologacao','producao')),
  issuer TEXT NOT NULL, series INTEGER NOT NULL CHECK(series BETWEEN 1 AND 999),
  number INTEGER NOT NULL CHECK(number BETWEEN 1 AND 999999999),
  reference TEXT NOT NULL UNIQUE, status TEXT NOT NULL,
  authority_code TEXT, authority_message TEXT, access_key TEXT, xml_path TEXT, danfe_path TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE(company_id,environment,cart_id),
  UNIQUE(issuer,environment,model,series,number),
  FOREIGN KEY(company_id,cart_id) REFERENCES sales_carts(company_id,id)
) STRICT;
CREATE INDEX fiscal_documents_history ON fiscal_documents(company_id,id DESC);
