CREATE TABLE users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  password TEXT, superadmin INTEGER NOT NULL DEFAULT 0 CHECK(superadmin IN (0,1))
) STRICT;
CREATE TABLE companies (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#6246cb', logo BLOB,
  headline TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  services TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
  submitted_at INTEGER, published_at INTEGER, publication TEXT CHECK(publication IS NULL OR json_valid(publication)),
  published_logo BLOB, created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE members (
  company_id INTEGER NOT NULL REFERENCES companies(id), user_id INTEGER NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK(role IN ('owner','staff','tutor')), PRIMARY KEY(company_id,user_id)
) STRICT;
CREATE TABLE claims (
  hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL
) STRICT;
CREATE TABLE sessions (
  hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), csrf TEXT NOT NULL, expires_at INTEGER NOT NULL
) STRICT;
CREATE TABLE login_attempts (
  key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, reset_at INTEGER NOT NULL
) STRICT;
CREATE TABLE audit (
  id INTEGER PRIMARY KEY, company_id INTEGER REFERENCES companies(id), user_id INTEGER NOT NULL REFERENCES users(id),
  action TEXT NOT NULL, target TEXT NOT NULL, created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX audit_company ON audit(company_id,id DESC);
CREATE TABLE clients (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), name TEXT NOT NULL,
  email TEXT NOT NULL, phone TEXT NOT NULL, document TEXT NOT NULL DEFAULT '', consent INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, UNIQUE(company_id,id)
) STRICT;
CREATE UNIQUE INDEX clients_document ON clients(company_id,document) WHERE document <> '';
CREATE INDEX clients_scope ON clients(company_id,name);
CREATE TABLE pets (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, client_id INTEGER NOT NULL,
  name TEXT NOT NULL, species TEXT NOT NULL, breed TEXT NOT NULL, birth_date TEXT NOT NULL DEFAULT '',
  UNIQUE(company_id,id), FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id)
) STRICT;
CREATE INDEX pets_scope ON pets(company_id,name);
CREATE TABLE client_accounts (
  company_id INTEGER NOT NULL, client_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY(company_id,user_id), FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  FOREIGN KEY(company_id,user_id) REFERENCES members(company_id,user_id)
) STRICT;
CREATE TABLE appointments (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, pet_id INTEGER NOT NULL,
  service TEXT NOT NULL, professional TEXT NOT NULL, starts_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Agendado' CHECK(status IN ('Agendado','Em atendimento','Concluído','Cancelado','Faltou')),
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id)
) STRICT;
CREATE UNIQUE INDEX appointments_slot ON appointments(company_id,professional COLLATE NOCASE,starts_at)
  WHERE status IN ('Agendado','Em atendimento');
CREATE INDEX appointments_scope ON appointments(company_id,starts_at);
