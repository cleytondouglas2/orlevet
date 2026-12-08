ALTER TABLE preventive_doses ADD COLUMN label_image BLOB CHECK(length(label_image) BETWEEN 4 AND 409600);
