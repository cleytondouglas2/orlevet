SET LOCAL search_path TO orlevet, pg_catalog;

CREATE TABLE staff_functions (
  company_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  function_code TEXT NOT NULL CHECK(function_code IN ('reception','veterinary','grooming','boarding')),
  PRIMARY KEY(company_id,user_id),
  FOREIGN KEY(company_id,user_id) REFERENCES members(company_id,user_id) ON DELETE CASCADE
);

INSERT INTO staff_functions(company_id,user_id,function_code)
SELECT m.company_id,m.user_id,CASE WHEN v.user_id IS NULL THEN 'reception' ELSE 'veterinary' END
FROM members m LEFT JOIN veterinarians v ON v.company_id=m.company_id AND v.user_id=m.user_id
WHERE m.role='staff';

ALTER TABLE staff_functions ENABLE ROW LEVEL SECURITY;
CREATE POLICY staff_functions_app ON staff_functions TO orlevet_app USING (true) WITH CHECK (true);
GRANT SELECT,INSERT,UPDATE ON staff_functions TO orlevet_app;
INSERT INTO migrations VALUES ('orlevet-postgres-v21');
