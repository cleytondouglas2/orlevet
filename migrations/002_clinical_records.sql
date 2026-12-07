CREATE TABLE veterinarians (
  company_id INTEGER NOT NULL, user_id INTEGER NOT NULL, crmv TEXT NOT NULL,
  PRIMARY KEY(company_id,user_id),
  FOREIGN KEY(company_id,user_id) REFERENCES members(company_id,user_id)
) STRICT;
CREATE TABLE records (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, pet_id INTEGER NOT NULL, author_id INTEGER NOT NULL,
  crmv TEXT NOT NULL, complaint TEXT NOT NULL, history TEXT NOT NULL, examination TEXT NOT NULL,
  assessment TEXT NOT NULL, plan TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  finalized_at INTEGER, UNIQUE(company_id,id),
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,author_id) REFERENCES veterinarians(company_id,user_id)
) STRICT;
CREATE INDEX records_patient ON records(company_id,pet_id,id DESC);
CREATE TABLE addenda (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, record_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL, crmv TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,record_id) REFERENCES records(company_id,id),
  FOREIGN KEY(company_id,author_id) REFERENCES veterinarians(company_id,user_id)
) STRICT;
CREATE TRIGGER records_final_no_update BEFORE UPDATE ON records WHEN OLD.finalized_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'finalized record is immutable'); END;
CREATE TRIGGER records_final_no_delete BEFORE DELETE ON records WHEN OLD.finalized_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'finalized record is immutable'); END;
CREATE TRIGGER addenda_no_update BEFORE UPDATE ON addenda
BEGIN SELECT RAISE(ABORT, 'addendum is immutable'); END;
CREATE TRIGGER addenda_no_delete BEFORE DELETE ON addenda
BEGIN SELECT RAISE(ABORT, 'addendum is immutable'); END;
CREATE TRIGGER addenda_final_only BEFORE INSERT ON addenda WHEN NOT EXISTS (
  SELECT 1 FROM records WHERE company_id=NEW.company_id AND id=NEW.record_id AND finalized_at IS NOT NULL
)
BEGIN SELECT RAISE(ABORT, 'addendum requires a finalized record'); END;
