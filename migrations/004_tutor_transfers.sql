ALTER TABLE appointments ADD COLUMN booked_client_id INTEGER;
UPDATE appointments SET booked_client_id=(
  SELECT client_id FROM pets WHERE pets.company_id=appointments.company_id AND pets.id=appointments.pet_id
);
CREATE TRIGGER appointments_booked_client AFTER INSERT ON appointments
BEGIN
  UPDATE appointments SET booked_client_id=(SELECT client_id FROM pets WHERE company_id=NEW.company_id AND id=NEW.pet_id)
  WHERE id=NEW.id;
END;
CREATE TABLE tutor_transfers (
  id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, pet_id INTEGER NOT NULL,
  previous_client_id INTEGER NOT NULL, new_client_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id), reason TEXT NOT NULL, created_at INTEGER NOT NULL,
  FOREIGN KEY(company_id,pet_id) REFERENCES pets(company_id,id),
  FOREIGN KEY(company_id,previous_client_id) REFERENCES clients(company_id,id),
  FOREIGN KEY(company_id,new_client_id) REFERENCES clients(company_id,id),
  CHECK(previous_client_id<>new_client_id)
) STRICT;
