CREATE TABLE patient_anamneses (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  pet_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL REFERENCES users(id),
  schema_version INTEGER NOT NULL CHECK(schema_version>0),
  answers TEXT NOT NULL CHECK(length(answers)<=16000),
  created_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id)
) STRICT;
CREATE INDEX patient_anamneses_history ON patient_anamneses(company_id,pet_id,id DESC);
