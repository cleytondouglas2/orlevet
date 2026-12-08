CREATE TABLE clinical_documents (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  pet_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('receita','cirurgia','anestesia','internacao','exames','recusa','alta','transferencia','eutanasia','consentimento')),
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','issued','void')),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  issued_at INTEGER,
  holder TEXT,
  crmv TEXT,
  pdf BLOB,
  pdf_sha256 TEXT,
  void_reason TEXT,
  CHECK ((issued_at IS NULL AND holder IS NULL AND crmv IS NULL AND pdf IS NULL AND pdf_sha256 IS NULL AND status<>'issued')
    OR (issued_at IS NOT NULL AND holder IS NOT NULL AND crmv IS NOT NULL AND pdf IS NOT NULL AND pdf_sha256 IS NOT NULL AND status<>'draft')),
  CHECK ((status='void') = (void_reason IS NOT NULL)),
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,client_id) REFERENCES clients(company_id,id),
  FOREIGN KEY(company_id,author_id) REFERENCES veterinarians(company_id,user_id),
  UNIQUE(company_id,id)
) STRICT;
CREATE INDEX clinical_documents_patient ON clinical_documents(company_id,pet_id,id DESC);
CREATE INDEX clinical_documents_queue ON clinical_documents(company_id,status,id DESC);
CREATE TABLE clinical_document_decisions (
  company_id INTEGER NOT NULL,
  document_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  decision TEXT NOT NULL CHECK(decision IN ('accepted','declined')),
  note TEXT NOT NULL,
  pdf_sha256 TEXT NOT NULL,
  decided_at INTEGER NOT NULL,
  PRIMARY KEY(company_id,document_id),
  FOREIGN KEY(company_id,document_id) REFERENCES clinical_documents(company_id,id)
) STRICT;

CREATE TRIGGER clinical_documents_protect_signed BEFORE UPDATE ON clinical_documents
WHEN OLD.issued_at IS NOT NULL AND (
  OLD.status<>'issued' OR NEW.status<>'void' OR OLD.issued_at IS NOT NEW.issued_at
  OR OLD.holder IS NOT NEW.holder OR OLD.crmv IS NOT NEW.crmv OR OLD.pdf IS NOT NEW.pdf
  OR OLD.pdf_sha256 IS NOT NEW.pdf_sha256 OR OLD.payload IS NOT NEW.payload OR OLD.client_id IS NOT NEW.client_id
)
BEGIN
  SELECT RAISE(ABORT,'O PDF assinado e seus dados de emissão são imutáveis.');
END;
