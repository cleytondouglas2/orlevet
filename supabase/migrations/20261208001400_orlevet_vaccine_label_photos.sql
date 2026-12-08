SET LOCAL search_path TO orlevet, pg_catalog;

ALTER TABLE preventive_doses ADD COLUMN label_image BYTEA CHECK(octet_length(label_image) BETWEEN 4 AND 409600);
GRANT UPDATE (label_image) ON preventive_doses TO orlevet_app;

INSERT INTO migrations VALUES ('orlevet-postgres-v10');
