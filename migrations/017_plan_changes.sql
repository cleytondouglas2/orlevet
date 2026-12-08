CREATE TABLE platform_subscriptions_new (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id),
  registered_by INTEGER UNIQUE REFERENCES users(id),
  plan_code TEXT NOT NULL REFERENCES platform_plans(code),
  trial_ends_at INTEGER NOT NULL,
  paid_until INTEGER
) STRICT;

CREATE TABLE platform_pix_new (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES platform_subscriptions_new(company_id),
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
  access_until INTEGER,
  UNIQUE(credential_id,provider_id)
) STRICT;
INSERT INTO platform_subscriptions_new SELECT * FROM platform_subscriptions;
INSERT INTO platform_pix_new SELECT *,NULL FROM platform_pix;

DROP TABLE platform_pix;
DROP TABLE platform_subscriptions;
ALTER TABLE platform_subscriptions_new RENAME TO platform_subscriptions;
ALTER TABLE platform_pix_new RENAME TO platform_pix;

CREATE UNIQUE INDEX platform_one_open_pix ON platform_pix(company_id) WHERE status IN ('creating','pending');
CREATE INDEX platform_pix_company ON platform_pix(company_id,id DESC);
CREATE INDEX platform_pending_pix_check ON platform_pix(last_attempt_at,id) WHERE status='pending';
