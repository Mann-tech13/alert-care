BEGIN;

CREATE TABLE "otp_verification_events" (
    "id" UUID NOT NULL,
    "client_ip_digest" BYTEA NOT NULL,
    "admitted_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "otp_verification_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "otp_verification_events_ip_digest_length_check"
        CHECK (octet_length("client_ip_digest") = 32)
);

CREATE INDEX "otp_verification_events_ip_admitted_at_idx"
    ON "otp_verification_events" ("client_ip_digest", "admitted_at");

COMMIT;
