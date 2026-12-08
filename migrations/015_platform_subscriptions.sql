CREATE TABLE platform_plans (
  code TEXT PRIMARY KEY CHECK(code IN ('petshop','clinica','completo')),
  price_cents INTEGER NOT NULL CHECK(price_cents BETWEEN 100 AND 10000)
) STRICT;
INSERT INTO platform_plans VALUES ('petshop',5990),('clinica',7990),('completo',9990);

CREATE TABLE platform_subscriptions (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id),
  registered_by INTEGER NOT NULL UNIQUE REFERENCES users(id),
  plan_code TEXT NOT NULL REFERENCES platform_plans(code),
  trial_ends_at INTEGER NOT NULL,
  paid_until INTEGER
) STRICT;

CREATE TABLE platform_gateway_credentials (
  id INTEGER PRIMARY KEY,
  endpoint TEXT NOT NULL,
  credentials TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE platform_pix (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES platform_subscriptions(company_id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  plan_code TEXT NOT NULL REFERENCES platform_plans(code),
  amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 100 AND 10000),
  credential_id INTEGER NOT NULL REFERENCES platform_gateway_credentials(id),
  request_key TEXT NOT NULL UNIQUE,
  payer TEXT,
  provider_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('creating','pending','paid','expired','failed')),
  pix_code TEXT,
  qr_png TEXT,
  expires_at INTEGER,
  created_at INTEGER NOT NULL,
  last_attempt_at INTEGER NOT NULL,
  paid_at INTEGER,
  UNIQUE(credential_id,provider_id)
) STRICT;
CREATE UNIQUE INDEX platform_one_open_pix ON platform_pix(company_id) WHERE status IN ('creating','pending');
CREATE INDEX platform_pix_company ON platform_pix(company_id,id DESC);
