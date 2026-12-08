SET LOCAL search_path TO orlevet, pg_catalog;

ALTER TABLE pets ADD COLUMN photo BYTEA CHECK(octet_length(photo) BETWEEN 4 AND 409600);
INSERT INTO migrations VALUES ('orlevet-postgres-v11');
