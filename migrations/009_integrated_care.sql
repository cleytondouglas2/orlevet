CREATE TABLE care_spaces (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL CHECK(kind IN ('hospital','boarding')),
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  UNIQUE(company_id,id), UNIQUE(company_id,kind,name)
) STRICT;

CREATE TABLE care_cases (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  space_id INTEGER,
  kind TEXT NOT NULL CHECK(kind IN ('grooming','hospital','lab','boarding')),
  title TEXT NOT NULL,
  stage INTEGER NOT NULL DEFAULT 0 CHECK(stage>=0),
  created_at INTEGER NOT NULL,
  finished_at INTEGER,
  outcome TEXT CHECK(outcome IN ('completed','cancelled')),
  UNIQUE(company_id,id),
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  FOREIGN KEY(company_id,space_id) REFERENCES care_spaces(company_id,id),
  CHECK((space_id IS NOT NULL) = (kind IN ('hospital','boarding'))),
  CHECK((finished_at IS NULL) = (outcome IS NULL))
) STRICT;
CREATE INDEX care_cases_queue ON care_cases(company_id,kind,finished_at,id DESC);
CREATE INDEX care_cases_patient ON care_cases(company_id,pet_id,id DESC);
CREATE UNIQUE INDEX care_space_occupied ON care_cases(company_id,space_id) WHERE space_id IS NOT NULL AND finished_at IS NULL;

CREATE TABLE care_events (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  case_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL REFERENCES users(id),
  stage INTEGER NOT NULL CHECK(stage>=0),
  internal_note TEXT NOT NULL DEFAULT '',
  shared_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,case_id) REFERENCES care_cases(company_id,id)
) STRICT;
CREATE INDEX care_events_case ON care_events(company_id,case_id,id DESC);

CREATE TABLE preventive_doses (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL REFERENCES users(id),
  crmv TEXT NOT NULL,
  name TEXT NOT NULL,
  vaccine_key TEXT NOT NULL,
  manufacturer TEXT NOT NULL,
  batch TEXT NOT NULL,
  expires_on TEXT NOT NULL,
  applied_on TEXT NOT NULL,
  due_on TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  CHECK(expires_on>=applied_on),
  CHECK(due_on IS NULL OR due_on>applied_on)
) STRICT;
CREATE INDEX preventive_doses_patient ON preventive_doses(company_id,pet_id,vaccine_key,applied_on,id);
CREATE INDEX preventive_doses_due ON preventive_doses(company_id,due_on);

CREATE TABLE patient_weights (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL REFERENCES users(id),
  grams INTEGER NOT NULL CHECK(grams BETWEEN 1 AND 5000000),
  measured_on TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id)
) STRICT;
CREATE INDEX patient_weights_patient ON patient_weights(company_id,pet_id,measured_on DESC,id DESC);

CREATE TABLE booking_requests (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  service TEXT NOT NULL,
  preferred_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','cancelled')),
  decision_note TEXT NOT NULL DEFAULT '',
  decided_at INTEGER,
  reviewed_by INTEGER REFERENCES users(id),
  appointment_id INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  FOREIGN KEY(company_id,appointment_id) REFERENCES appointments(company_id,id),
  CHECK((status='accepted') = (appointment_id IS NOT NULL)),
  CHECK((status='pending') = (decided_at IS NULL))
) STRICT;
CREATE UNIQUE INDEX booking_requests_pending ON booking_requests(company_id,pet_id,service) WHERE status='pending';
CREATE INDEX booking_requests_queue ON booking_requests(company_id,status,id DESC);
CREATE INDEX booking_requests_client ON booking_requests(company_id,client_id,id DESC);

CREATE UNIQUE INDEX cash_movements_company_id ON cash_movements(company_id,id);
CREATE TABLE financial_titles (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  client_id INTEGER,
  direction TEXT NOT NULL CHECK(direction IN ('payable','receivable')),
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 100000000),
  due_on TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  settled_at INTEGER,
  settled_by INTEGER REFERENCES users(id),
  movement_id INTEGER,
  payment TEXT CHECK(payment IN ('Dinheiro','Pix','Cartão','Boleto','Transferência','Outro')),
  cancelled_at INTEGER,
  cancelled_by INTEGER REFERENCES users(id),
  CHECK((settled_at IS NOT NULL) = (movement_id IS NOT NULL)),
  CHECK((settled_at IS NOT NULL) = (settled_by IS NOT NULL)),
  CHECK((settled_at IS NOT NULL) = (payment IS NOT NULL)),
  CHECK((cancelled_at IS NOT NULL) = (cancelled_by IS NOT NULL)),
  CHECK(cancelled_at IS NULL OR settled_at IS NULL),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  FOREIGN KEY(company_id,movement_id) REFERENCES cash_movements(company_id,id),
  UNIQUE(company_id,movement_id)
) STRICT;
CREATE INDEX financial_titles_due ON financial_titles(company_id,due_on,id);

CREATE TABLE storefront_products (
  company_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0,1)),
  PRIMARY KEY(company_id,product_id),
  FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id)
) STRICT;

CREATE TABLE store_orders (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  cart_id INTEGER,
  label TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 99),
  unit_price INTEGER NOT NULL CHECK(unit_price>0),
  created_at INTEGER NOT NULL,
  delivered_at INTEGER,
  cancelled_at INTEGER,
  cancelled_by INTEGER REFERENCES users(id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id),
  FOREIGN KEY(company_id,cart_id) REFERENCES sales_carts(company_id,id),
  CHECK(delivered_at IS NULL OR (cart_id IS NOT NULL AND cancelled_at IS NULL)),
  CHECK((cancelled_at IS NOT NULL) = (cancelled_by IS NOT NULL)),
  UNIQUE(company_id,cart_id)
) STRICT;
CREATE UNIQUE INDEX store_product_open_order ON store_orders(company_id,client_id,product_id)
  WHERE delivered_at IS NULL AND cancelled_at IS NULL;
CREATE INDEX store_orders_queue ON store_orders(company_id,delivered_at,cancelled_at,id DESC);
