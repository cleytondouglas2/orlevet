CREATE TABLE staff_functions (
  company_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  function_code TEXT NOT NULL CHECK(function_code IN ('reception','veterinary','grooming','boarding')),
  PRIMARY KEY(company_id,user_id),
  FOREIGN KEY(company_id,user_id) REFERENCES members(company_id,user_id) ON DELETE CASCADE
) STRICT;

INSERT INTO staff_functions(company_id,user_id,function_code)
SELECT m.company_id,m.user_id,CASE WHEN v.user_id IS NULL THEN 'reception' ELSE 'veterinary' END
FROM members m LEFT JOIN veterinarians v ON v.company_id=m.company_id AND v.user_id=m.user_id
WHERE m.role='staff';
