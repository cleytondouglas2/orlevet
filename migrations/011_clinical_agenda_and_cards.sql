ALTER TABLE appointments ADD COLUMN veterinarian_id INTEGER;
CREATE UNIQUE INDEX appointments_veterinarian_slot ON appointments(company_id,veterinarian_id,starts_at)
  WHERE veterinarian_id IS NOT NULL AND status IN ('Agendado','Em atendimento');
CREATE INDEX appointments_veterinarian_agenda ON appointments(company_id,veterinarian_id,starts_at);

CREATE TABLE veterinary_appointment_events (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  appointment_id INTEGER NOT NULL,
  actor_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('assigned','rescheduled','started','completed','no_show','cancelled')),
  previous_at TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,appointment_id) REFERENCES appointments(company_id,id),
  FOREIGN KEY(company_id,actor_id) REFERENCES veterinarians(company_id,user_id)
) STRICT;
CREATE INDEX veterinary_appointment_events_ref ON veterinary_appointment_events(company_id,appointment_id,id DESC);

ALTER TABLE veterinarians ADD COLUMN certificate_cpf_proof TEXT;

CREATE TABLE signed_vaccination_cards (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  veterinarian_id INTEGER NOT NULL,
  crmv TEXT NOT NULL,
  certificate_holder TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  entry_count INTEGER NOT NULL CHECK(entry_count>0),
  pdf_sha256 TEXT NOT NULL UNIQUE,
  pdf BLOB NOT NULL,
  revoked_at INTEGER,
  revoked_by INTEGER,
  revocation_reason TEXT,
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  FOREIGN KEY(company_id,veterinarian_id) REFERENCES veterinarians(company_id,user_id),
  FOREIGN KEY(company_id,revoked_by) REFERENCES veterinarians(company_id,user_id),
  CHECK((revoked_at IS NULL) = (revoked_by IS NULL)),
  CHECK((revoked_at IS NULL) = (revocation_reason IS NULL))
) STRICT;
CREATE INDEX signed_vaccination_cards_patient ON signed_vaccination_cards(company_id,pet_id,client_id,id DESC);

CREATE TRIGGER appointments_veterinarian_scope_insert
BEFORE INSERT ON appointments WHEN NEW.veterinarian_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM veterinarians WHERE company_id=NEW.company_id AND user_id=NEW.veterinarian_id
)
BEGIN SELECT RAISE(ABORT,'appointment veterinarian outside company'); END;
CREATE TRIGGER appointments_veterinarian_scope_update
BEFORE UPDATE OF company_id,veterinarian_id ON appointments WHEN NEW.veterinarian_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM veterinarians WHERE company_id=NEW.company_id AND user_id=NEW.veterinarian_id
)
BEGIN SELECT RAISE(ABORT,'appointment veterinarian outside company'); END;
