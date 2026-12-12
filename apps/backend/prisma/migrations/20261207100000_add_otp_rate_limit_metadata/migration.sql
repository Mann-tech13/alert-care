ALTER TABLE "auth_challenges"
  ADD COLUMN "invalidated_at" TIMESTAMPTZ(6),
  ADD COLUMN "client_ip_digest" BYTEA NOT NULL;

ALTER TABLE "auth_challenges"
  ADD CONSTRAINT "auth_challenges_client_ip_digest_length_check"
    CHECK (octet_length("client_ip_digest") = 32),
  ADD CONSTRAINT "auth_challenges_consumed_invalidated_exclusive_check"
    CHECK ("consumed_at" IS NULL OR "invalidated_at" IS NULL),
  ADD CONSTRAINT "auth_challenges_attempt_count_max_check"
    CHECK ("attempt_count" <= 5);

CREATE INDEX "auth_challenges_client_ip_digest_created_at_idx"
  ON "auth_challenges" ("client_ip_digest", "created_at");
