BEGIN;

CREATE UNIQUE INDEX "sessions_id_platform_key"
    ON "sessions" ("id", "platform");

CREATE TABLE "session_refresh_token_history" (
    "token_digest" TEXT NOT NULL,
    "session_id" UUID NOT NULL,
    "session_platform" TEXT NOT NULL DEFAULT 'ANDROID',
    "rotated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "session_refresh_token_history_pkey"
        PRIMARY KEY ("token_digest"),
    CONSTRAINT "session_refresh_token_history_digest_format_check"
        CHECK (
            char_length("token_digest") = 64
            AND "token_digest" !~ '[^0-9a-f]'
        ),
    CONSTRAINT "session_refresh_token_history_android_check"
        CHECK ("session_platform" = 'ANDROID'),
    CONSTRAINT "session_refresh_token_history_session_fkey"
        FOREIGN KEY ("session_id", "session_platform")
        REFERENCES "sessions" ("id", "platform")
        ON DELETE RESTRICT
        ON UPDATE RESTRICT
);

CREATE INDEX "session_refresh_token_history_session_rotated_at_idx"
    ON "session_refresh_token_history" ("session_id", "rotated_at");

COMMIT;
