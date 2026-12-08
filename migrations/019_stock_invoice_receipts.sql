CREATE TABLE stock_invoice_receipts (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  access_key TEXT NOT NULL CHECK(length(access_key)=44),
  source TEXT NOT NULL CHECK(source IN ('xml','key')),
  xml TEXT NOT NULL,
  invoice TEXT NOT NULL,
  settings_updated_at INTEGER NOT NULL,
  verified_at INTEGER NOT NULL,
  received_at INTEGER,
  received_by INTEGER,
  allocations TEXT,
  UNIQUE(company_id,access_key),
  FOREIGN KEY(company_id,received_by) REFERENCES members(company_id,user_id),
  CHECK((received_at IS NULL AND received_by IS NULL AND allocations IS NULL) OR
        (received_at IS NOT NULL AND received_by IS NOT NULL AND allocations IS NOT NULL))
) STRICT;
CREATE INDEX stock_invoice_receipts_history ON stock_invoice_receipts(company_id,received_at DESC,id DESC);
