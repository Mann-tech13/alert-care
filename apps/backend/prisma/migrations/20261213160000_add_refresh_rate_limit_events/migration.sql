BEGIN;
CREATE TABLE "refresh_rate_limit_events" ("id" UUID PRIMARY KEY, "client_ip_digest" BYTEA NOT NULL CHECK (octet_length("client_ip_digest") = 32), "admitted_at" TIMESTAMPTZ(6) NOT NULL);
CREATE INDEX "refresh_rate_limit_events_ip_admitted_at_idx" ON "refresh_rate_limit_events" ("client_ip_digest", "admitted_at");
COMMIT;
