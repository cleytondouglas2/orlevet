SET LOCAL search_path TO orlevet, pg_catalog;

ALTER TABLE fiscal_documents ADD COLUMN sefaz_key TEXT;
ALTER TABLE fiscal_documents ADD COLUMN sefaz_uf TEXT;
ALTER TABLE fiscal_documents ADD COLUMN signed_xml TEXT;
ALTER TABLE fiscal_documents ADD COLUMN digest TEXT;
ALTER TABLE fiscal_documents ADD COLUMN lot TEXT;
ALTER TABLE fiscal_documents ADD COLUMN receipt TEXT;
ALTER TABLE fiscal_documents ADD COLUMN authorized_xml TEXT;
ALTER TABLE fiscal_documents ADD COLUMN last_sent_at BIGINT;
CREATE UNIQUE INDEX fiscal_sefaz_key ON fiscal_documents(environment,sefaz_key) WHERE sefaz_key IS NOT NULL;

INSERT INTO migrations VALUES ('orlevet-postgres-v17');
