CREATE TABLE partner_preferences (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id),
  benchmark INTEGER NOT NULL DEFAULT 0 CHECK(benchmark IN (0,1)),
  directory INTEGER NOT NULL DEFAULT 0 CHECK(directory IN (0,1)),
  specialties TEXT NOT NULL DEFAULT '',
  public_capacity TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE partner_receipts (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  reference TEXT NOT NULL,
  received_on TEXT NOT NULL,
  method TEXT NOT NULL CHECK(method IN ('Pix','Cartão','Dinheiro')),
  cents INTEGER NOT NULL CHECK(cents>0),
  cart_id INTEGER,
  recorded_by INTEGER NOT NULL REFERENCES users(id),
  matched_by INTEGER REFERENCES users(id),
  matched_at INTEGER,
  UNIQUE(company_id,method,reference), UNIQUE(company_id,cart_id),
  FOREIGN KEY(company_id,cart_id) REFERENCES sales_carts(company_id,id),
  CHECK((cart_id IS NULL)=(matched_at IS NULL) AND (cart_id IS NULL)=(matched_by IS NULL))
) STRICT;
CREATE INDEX partner_receipts_pending ON partner_receipts(company_id,matched_at,received_on);

CREATE TABLE partner_case_billing (
  company_id INTEGER NOT NULL,
  case_id INTEGER NOT NULL,
  cart_id INTEGER NOT NULL,
  PRIMARY KEY(company_id,case_id), UNIQUE(company_id,cart_id),
  FOREIGN KEY(company_id,case_id) REFERENCES care_cases(company_id,id),
  FOREIGN KEY(company_id,cart_id) REFERENCES sales_carts(company_id,id)
) STRICT;

CREATE TABLE partner_costs (
  company_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  minutes INTEGER NOT NULL CHECK(minutes>0),
  supplies INTEGER NOT NULL CHECK(supplies>=0),
  labor_hour INTEGER NOT NULL CHECK(labor_hour>=0),
  commission_bps INTEGER NOT NULL CHECK(commission_bps BETWEEN 0 AND 10000),
  fees_bps INTEGER NOT NULL CHECK(fees_bps BETWEEN 0 AND 10000),
  PRIMARY KEY(company_id,product_id),
  FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id)
) STRICT;

CREATE TABLE partner_lots (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  batch TEXT NOT NULL,
  expires_on TEXT NOT NULL,
  units INTEGER NOT NULL CHECK(units BETWEEN 0 AND 100000000),
  UNIQUE(company_id,product_id,batch),
  FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id)
) STRICT;
CREATE INDEX partner_lots_expiry ON partner_lots(company_id,product_id,expires_on,id);

CREATE TABLE partner_stock_tasks (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  case_id INTEGER,
  units INTEGER NOT NULL CHECK(units BETWEEN 1 AND 100000000),
  kind TEXT NOT NULL CHECK(kind IN ('consumption','purchase')),
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','cancelled','completed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id),
  FOREIGN KEY(company_id,case_id) REFERENCES care_cases(company_id,id),
  CHECK((kind='consumption')=(case_id IS NOT NULL))
) STRICT;
CREATE INDEX partner_stock_tasks_queue ON partner_stock_tasks(company_id,status,kind);

CREATE TABLE partner_waitlist (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  service TEXT NOT NULL,
  from_day TEXT NOT NULL,
  to_day TEXT NOT NULL,
  from_time TEXT NOT NULL,
  to_time TEXT NOT NULL,
  notice_min INTEGER NOT NULL CHECK(notice_min BETWEEN 15 AND 1440),
  created_at INTEGER NOT NULL,
  closed_at INTEGER,
  UNIQUE(company_id,id),
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id)
) STRICT;
CREATE UNIQUE INDEX partner_waitlist_active ON partner_waitlist(company_id,pet_id,service) WHERE closed_at IS NULL;
CREATE INDEX partner_waitlist_window ON partner_waitlist(company_id,service,closed_at,to_day);

ALTER TABLE appointments ADD COLUMN partner_hold_until INTEGER;
CREATE INDEX appointments_partner_hold ON appointments(company_id,partner_hold_until) WHERE partner_hold_until IS NOT NULL;
CREATE TABLE partner_invitations (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  wait_id INTEGER NOT NULL,
  cancelled_id INTEGER NOT NULL,
  appointment_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'offered' CHECK(status IN ('offered','accepted','declined','expired','cancelled')),
  created_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,wait_id) REFERENCES partner_waitlist(company_id,id),
  FOREIGN KEY(company_id,cancelled_id) REFERENCES appointments(company_id,id),
  FOREIGN KEY(company_id,appointment_id) REFERENCES appointments(company_id,id),
  UNIQUE(company_id,appointment_id)
) STRICT;
CREATE UNIQUE INDEX partner_invites_slot ON partner_invitations(company_id,cancelled_id) WHERE status IN ('offered','accepted');
CREATE UNIQUE INDEX partner_invites_tutor ON partner_invitations(company_id,wait_id) WHERE status='offered';

CREATE TABLE partner_journeys (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('Consulta','Cirurgia','Alta hospitalar')),
  instructions TEXT NOT NULL,
  question TEXT NOT NULL,
  due_at TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  answered_at INTEGER,
  answer TEXT,
  attention INTEGER CHECK(attention IN (0,1)),
  reviewed_at INTEGER,
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  FOREIGN KEY(company_id,author_id) REFERENCES veterinarians(company_id,user_id)
) STRICT;
CREATE INDEX partner_journey_queue ON partner_journeys(company_id,reviewed_at,due_at);

CREATE TABLE partner_referrals (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  target_id INTEGER NOT NULL REFERENCES companies(id),
  pet_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  document_id INTEGER,
  specialty TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'consent' CHECK(status IN ('consent','requested','accepted','declined','completed','revoked')),
  consent_at INTEGER,
  consent_by INTEGER REFERENCES users(id),
  reply TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK(target_id<>company_id),
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  FOREIGN KEY(company_id,author_id) REFERENCES veterinarians(company_id,user_id),
  FOREIGN KEY(company_id,document_id) REFERENCES clinical_documents(company_id,id)
) STRICT;
CREATE INDEX partner_referrals_destination ON partner_referrals(target_id,status,id);
CREATE INDEX partner_referrals_origin ON partner_referrals(company_id,client_id,id);

CREATE TABLE partner_recoveries (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  service TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('return','grooming','quote')),
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','sent','responded','cancelled')),
  booking_id INTEGER REFERENCES booking_requests(id),
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id)
) STRICT;
CREATE UNIQUE INDEX partner_recovery_open ON partner_recoveries(company_id,pet_id,service) WHERE status IN ('draft','sent');
CREATE INDEX partner_recoveries_queue ON partner_recoveries(company_id,status,id);

CREATE TABLE partner_rooms (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  UNIQUE(company_id,id), UNIQUE(company_id,name)
) STRICT;

CREATE TABLE partner_room_visits (
  company_id INTEGER NOT NULL,
  appointment_id INTEGER NOT NULL,
  room_id INTEGER NOT NULL,
  assigned_at INTEGER NOT NULL,
  PRIMARY KEY(company_id,appointment_id),
  FOREIGN KEY(company_id,room_id) REFERENCES partner_rooms(company_id,id),
  FOREIGN KEY(company_id,appointment_id) REFERENCES appointments(company_id,id)
) STRICT;

CREATE TABLE partner_notices (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  appointment_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,appointment_id) REFERENCES appointments(company_id,id),
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  UNIQUE(company_id,appointment_id,client_id)
) STRICT;
CREATE INDEX partner_notices_client ON partner_notices(company_id,client_id,id);
