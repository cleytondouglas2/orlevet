CREATE TABLE visit_tags (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  appointment_id INTEGER,
  case_id INTEGER,
  code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  CHECK(appointment_id IS NOT NULL OR case_id IS NOT NULL),
  UNIQUE(company_id,id), UNIQUE(company_id,appointment_id), UNIQUE(company_id,case_id),
  FOREIGN KEY(company_id,pet_id,appointment_id) REFERENCES appointments(company_id,pet_id,id),
  FOREIGN KEY(company_id,pet_id,case_id) REFERENCES care_cases(company_id,pet_id,id)
) STRICT;

CREATE TABLE visit_checkins (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  appointment_id INTEGER NOT NULL,
  arrived_at INTEGER NOT NULL,
  arrived_by INTEGER REFERENCES users(id),
  called_at INTEGER,
  called_by INTEGER REFERENCES users(id),
  UNIQUE(company_id,appointment_id),
  FOREIGN KEY(company_id,appointment_id) REFERENCES appointments(company_id,id)
) STRICT;
CREATE INDEX visit_checkins_queue ON visit_checkins(company_id,arrived_at,id);

CREATE TABLE visit_lobby (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id),
  code TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE visit_arrival_passes (
  company_id INTEGER NOT NULL,
  appointment_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  digest TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  PRIMARY KEY(company_id,appointment_id),
  FOREIGN KEY(company_id,appointment_id) REFERENCES appointments(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id)
) STRICT;

CREATE TABLE visit_pickups (
  company_id INTEGER NOT NULL,
  case_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  delegate TEXT NOT NULL,
  digest TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  collected_at INTEGER,
  collected_by INTEGER REFERENCES users(id),
  belongings TEXT,
  PRIMARY KEY(company_id,case_id),
  FOREIGN KEY(company_id,case_id) REFERENCES care_cases(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id)
) STRICT;

CREATE TABLE bedside_lots (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  plan_id INTEGER NOT NULL,
  barcode TEXT NOT NULL,
  batch TEXT NOT NULL,
  expires_on TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  UNIQUE(company_id,id), UNIQUE(company_id,plan_id,barcode,batch),
  FOREIGN KEY(company_id,plan_id) REFERENCES medication_plans(company_id,id)
) STRICT;

CREATE TABLE bedside_checks (
  company_id INTEGER NOT NULL,
  slot_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  lot_id INTEGER NOT NULL,
  checked_at INTEGER NOT NULL,
  variance TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(company_id,slot_id,user_id),
  FOREIGN KEY(company_id,slot_id) REFERENCES medication_slots(company_id,id),
  FOREIGN KEY(company_id,user_id) REFERENCES veterinarians(company_id,user_id),
  FOREIGN KEY(company_id,lot_id) REFERENCES bedside_lots(company_id,id)
) STRICT;

CREATE TABLE visit_voice_consents (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  appointment_id INTEGER,
  consented_at INTEGER NOT NULL,
  UNIQUE(company_id,id),
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  FOREIGN KEY(company_id,author_id) REFERENCES veterinarians(company_id,user_id),
  FOREIGN KEY(company_id,pet_id,appointment_id) REFERENCES appointments(company_id,pet_id,id)
) STRICT;
CREATE INDEX visit_voice_author ON visit_voice_consents(company_id,pet_id,author_id,id);

CREATE TABLE clinical_photos (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  region TEXT NOT NULL,
  captured_on TEXT NOT NULL,
  measurement TEXT NOT NULL,
  notes TEXT NOT NULL,
  jpeg BLOB NOT NULL CHECK(length(jpeg)<=500000),
  created_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,author_id) REFERENCES veterinarians(company_id,user_id)
) STRICT;
CREATE INDEX clinical_photos_patient ON clinical_photos(company_id,pet_id,region,captured_on,id);
