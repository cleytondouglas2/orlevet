SET LOCAL search_path TO orlevet, pg_catalog;

ALTER TABLE platform_subscriptions ALTER COLUMN registered_by DROP NOT NULL;
ALTER TABLE platform_pix ADD COLUMN access_until BIGINT;
GRANT UPDATE (access_until) ON platform_pix TO orlevet_app;
CREATE INDEX platform_pending_pix_check ON platform_pix(last_attempt_at,id) WHERE status='pending';
INSERT INTO migrations VALUES ('orlevet-postgres-v14');
