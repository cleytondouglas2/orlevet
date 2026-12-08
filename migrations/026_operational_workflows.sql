ALTER TABLE clients ADD COLUMN whatsapp_consent INTEGER NOT NULL DEFAULT 0 CHECK(whatsapp_consent IN (0,1));
ALTER TABLE partner_stock_tasks ADD COLUMN supplier_cnpj TEXT;
ALTER TABLE partner_stock_tasks ADD COLUMN expected_unit_cents INTEGER;
ALTER TABLE partner_stock_tasks ADD COLUMN invoice_receipt_id INTEGER;
ALTER TABLE appointments ADD COLUMN tutor_confirmed_at INTEGER;
ALTER TABLE booking_requests ADD COLUMN source_appointment_id INTEGER;

CREATE TABLE whatsapp_settings (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id),
  phone_id TEXT NOT NULL UNIQUE,
  graph_version TEXT NOT NULL,
  language TEXT NOT NULL,
  confirmation_template TEXT NOT NULL,
  invitation_template TEXT NOT NULL,
  schedule TEXT NOT NULL,
  credentials TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  automatic_invites INTEGER NOT NULL DEFAULT 0 CHECK(automatic_invites IN (0,1)),
  configured_by INTEGER NOT NULL REFERENCES users(id),
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE whatsapp_outbox (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  client_id INTEGER NOT NULL,
  appointment_id INTEGER NOT NULL,
  invite_id INTEGER,
  kind TEXT NOT NULL CHECK(kind IN ('confirmation','invitation','options','notice')),
  dedupe_key TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  contact TEXT NOT NULL,
  appointment_time TEXT NOT NULL,
  payload TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','failed','review','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  provider_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  used_at INTEGER,
  UNIQUE(company_id,dedupe_key),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  FOREIGN KEY(company_id,appointment_id) REFERENCES appointments(company_id,id)
) STRICT;
CREATE INDEX whatsapp_outbox_queue ON whatsapp_outbox(company_id,status,next_at,id);
CREATE INDEX whatsapp_outbox_appointment ON whatsapp_outbox(company_id,appointment_id,kind);

CREATE TABLE whatsapp_events (
  company_id INTEGER NOT NULL REFERENCES companies(id),
  provider_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(company_id,provider_id)
) STRICT;

CREATE TABLE hospital_handoffs (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  case_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  crmv TEXT NOT NULL,
  note TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  acknowledged_by INTEGER REFERENCES users(id),
  acknowledged_at INTEGER,
  FOREIGN KEY(company_id,case_id) REFERENCES care_cases(company_id,id),
  FOREIGN KEY(company_id,author_id) REFERENCES veterinarians(company_id,user_id)
) STRICT;
CREATE INDEX hospital_handoffs_latest ON hospital_handoffs(company_id,case_id,id DESC);

CREATE TABLE operation_rules (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  event TEXT NOT NULL CHECK(event IN ('fiscal','stock','medication','agenda')),
  assignee_id INTEGER NOT NULL REFERENCES users(id),
  deadline_hours INTEGER NOT NULL CHECK(deadline_hours BETWEEN 1 AND 168),
  threshold INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  authored_by INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  UNIQUE(company_id,id)
) STRICT;
CREATE INDEX operation_rules_company ON operation_rules(company_id,active,id);
CREATE TABLE operation_tasks (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  rule_id INTEGER NOT NULL,
  assignee_id INTEGER NOT NULL REFERENCES users(id),
  source_key TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  evidence TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  due_at INTEGER NOT NULL,
  closed_at INTEGER,
  closed_by INTEGER REFERENCES users(id),
  result TEXT,
  UNIQUE(company_id,rule_id,source_key),
  FOREIGN KEY(company_id,rule_id) REFERENCES operation_rules(company_id,id)
) STRICT;
CREATE INDEX operation_tasks_queue ON operation_tasks(company_id,assignee_id,closed_at,due_at);
