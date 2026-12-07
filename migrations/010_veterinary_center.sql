ALTER TABLE veterinarians ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1));

CREATE UNIQUE INDEX appointments_patient_context ON appointments(company_id,pet_id,id);
CREATE UNIQUE INDEX care_cases_patient_context ON care_cases(company_id,pet_id,id);

CREATE TABLE clinical_flags (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  crmv TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('allergy','reaction','condition','restriction','precaution')),
  title TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  resolved_by INTEGER,
  resolution TEXT,
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,author_id) REFERENCES veterinarians(company_id,user_id),
  FOREIGN KEY(company_id,resolved_by) REFERENCES veterinarians(company_id,user_id),
  CHECK((resolved_at IS NULL) = (resolved_by IS NULL)),
  CHECK((resolved_at IS NULL) = (resolution IS NULL))
) STRICT;
CREATE INDEX clinical_flags_patient ON clinical_flags(company_id,pet_id,resolved_at,id DESC);

CREATE TABLE clinical_observations (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  crmv TEXT NOT NULL,
  appointment_id INTEGER,
  hospital_id INTEGER,
  observed_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  temp_tenths INTEGER,
  heart_rate INTEGER,
  respiratory_rate INTEGER,
  systolic INTEGER,
  diastolic INTEGER,
  oxygen_pct INTEGER,
  pain_score INTEGER,
  weight_grams INTEGER,
  notes TEXT NOT NULL,
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,author_id) REFERENCES veterinarians(company_id,user_id),
  FOREIGN KEY(company_id,pet_id,appointment_id) REFERENCES appointments(company_id,pet_id,id),
  FOREIGN KEY(company_id,pet_id,hospital_id) REFERENCES care_cases(company_id,pet_id,id),
  CHECK(appointment_id IS NULL OR hospital_id IS NULL),
  CHECK((systolic IS NULL) = (diastolic IS NULL)),
  CHECK(systolic IS NULL OR systolic>=diastolic)
) STRICT;
CREATE INDEX clinical_observations_patient ON clinical_observations(company_id,pet_id,observed_at DESC,id DESC);

CREATE TABLE medication_plans (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  crmv TEXT NOT NULL,
  appointment_id INTEGER,
  hospital_id INTEGER,
  setting TEXT NOT NULL CHECK(setting IN ('clinic','home','hospital')),
  category TEXT NOT NULL CHECK(category IN ('medication','antitoxic','dewormer','antiparasitic','supplement','other')),
  name TEXT NOT NULL,
  dose TEXT NOT NULL,
  administration_route TEXT NOT NULL,
  instructions TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  stopped_at INTEGER,
  stopped_by INTEGER,
  stop_reason TEXT,
  UNIQUE(company_id,id),
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,author_id) REFERENCES veterinarians(company_id,user_id),
  FOREIGN KEY(company_id,stopped_by) REFERENCES veterinarians(company_id,user_id),
  FOREIGN KEY(company_id,pet_id,appointment_id) REFERENCES appointments(company_id,pet_id,id),
  FOREIGN KEY(company_id,pet_id,hospital_id) REFERENCES care_cases(company_id,pet_id,id),
  CHECK(appointment_id IS NULL OR hospital_id IS NULL),
  CHECK((setting='hospital') = (hospital_id IS NOT NULL)),
  CHECK((stopped_at IS NULL) = (stopped_by IS NULL)),
  CHECK((stopped_at IS NULL) = (stop_reason IS NULL))
) STRICT;
CREATE INDEX medication_plans_patient ON medication_plans(company_id,pet_id,id DESC);
CREATE INDEX medication_plans_hospital ON medication_plans(company_id,hospital_id,stopped_at);

CREATE TABLE medication_slots (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  plan_id INTEGER NOT NULL,
  scheduled_at INTEGER NOT NULL,
  UNIQUE(company_id,id), UNIQUE(company_id,plan_id,scheduled_at),
  FOREIGN KEY(company_id,plan_id) REFERENCES medication_plans(company_id,id)
) STRICT;
CREATE INDEX medication_slots_worklist ON medication_slots(company_id,scheduled_at,id);

CREATE TABLE medication_outcomes (
  company_id INTEGER NOT NULL,
  slot_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  crmv TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK(outcome IN ('given','omitted')),
  occurred_at INTEGER NOT NULL,
  recorded_at INTEGER NOT NULL,
  notes TEXT NOT NULL,
  PRIMARY KEY(company_id,slot_id),
  FOREIGN KEY(company_id,slot_id) REFERENCES medication_slots(company_id,id),
  FOREIGN KEY(company_id,author_id) REFERENCES veterinarians(company_id,user_id),
  CHECK(outcome<>'omitted' OR LENGTH(TRIM(notes))>0),
  CHECK(occurred_at<=recorded_at)
) STRICT;

CREATE UNIQUE INDEX records_patient_context ON records(company_id,pet_id,id);
CREATE TABLE clinical_record_contexts (
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  record_id INTEGER NOT NULL,
  appointment_id INTEGER,
  hospital_id INTEGER,
  PRIMARY KEY(company_id,record_id),
  FOREIGN KEY(company_id,pet_id,record_id) REFERENCES records(company_id,pet_id,id),
  FOREIGN KEY(company_id,pet_id,appointment_id) REFERENCES appointments(company_id,pet_id,id),
  FOREIGN KEY(company_id,pet_id,hospital_id) REFERENCES care_cases(company_id,pet_id,id),
  CHECK((appointment_id IS NULL) <> (hospital_id IS NULL))
) STRICT;
