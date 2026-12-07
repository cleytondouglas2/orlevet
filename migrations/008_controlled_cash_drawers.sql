CREATE TABLE cash_permissions (
  company_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  open_allowed INTEGER NOT NULL CHECK(open_allowed IN (0,1)),
  close_allowed INTEGER NOT NULL CHECK(close_allowed IN (0,1)),
  PRIMARY KEY(company_id,user_id),
  FOREIGN KEY(company_id,user_id) REFERENCES members(company_id,user_id)
) STRICT;
CREATE TABLE cash_registers (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL,
  operator_id INTEGER NOT NULL,
  opened_by INTEGER NOT NULL REFERENCES users(id),
  opened_at INTEGER NOT NULL,
  opening_cash INTEGER NOT NULL CHECK(opening_cash>=0),
  closed_by INTEGER REFERENCES users(id),
  closed_at INTEGER,
  counted_cash INTEGER CHECK(counted_cash>=0),
  expected_cash INTEGER CHECK(expected_cash>=0),
  UNIQUE(company_id,id),
  FOREIGN KEY(company_id,operator_id) REFERENCES members(company_id,user_id),
  CHECK((closed_at IS NULL AND closed_by IS NULL AND counted_cash IS NULL AND expected_cash IS NULL) OR
    (closed_at IS NOT NULL AND closed_at>=opened_at AND closed_by IS NOT NULL AND counted_cash IS NOT NULL AND expected_cash IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX cash_register_one_open ON cash_registers(company_id,operator_id) WHERE closed_at IS NULL;
ALTER TABLE sales ADD COLUMN cash_register_id INTEGER REFERENCES cash_registers(id);
CREATE INDEX sales_cash_register ON sales(company_id,cash_register_id);
