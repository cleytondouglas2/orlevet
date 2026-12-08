ALTER TABLE fiscal_documents ADD COLUMN emission_type TEXT NOT NULL DEFAULT '1' CHECK(emission_type IN ('1','6','7','9'));
ALTER TABLE fiscal_documents ADD COLUMN fiscal_emitted_at TEXT;
ALTER TABLE fiscal_documents ADD COLUMN recipient_form TEXT;
ALTER TABLE fiscal_documents ADD COLUMN contingency_at TEXT;
ALTER TABLE fiscal_documents ADD COLUMN contingency_reason TEXT;
CREATE UNIQUE INDEX fiscal_documents_company_ref ON fiscal_documents(company_id,id);
CREATE TABLE fiscal_xml_revisions (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  document_id INTEGER NOT NULL,
  saved_at INTEGER NOT NULL,
  sefaz_key TEXT NOT NULL,
  signed_xml TEXT NOT NULL,
  authority_code TEXT,
  authority_message TEXT,
  FOREIGN KEY(company_id,document_id) REFERENCES fiscal_documents(company_id,id)
) STRICT;
CREATE INDEX fiscal_xml_revision_company ON fiscal_xml_revisions(company_id,document_id,id DESC);
