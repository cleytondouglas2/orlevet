SET LOCAL search_path TO orlevet, pg_catalog;

CREATE TABLE fiscal_lab_access (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
);
ALTER TABLE fiscal_lab_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY fiscal_lab_access_read ON fiscal_lab_access FOR SELECT TO orlevet_app USING (true);
GRANT SELECT ON fiscal_lab_access TO orlevet_app;
INSERT INTO migrations VALUES ('orlevet-postgres-v19');
