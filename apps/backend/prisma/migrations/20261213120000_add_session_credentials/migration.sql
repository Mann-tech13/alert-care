BEGIN;

ALTER TABLE "sessions"
    ADD COLUMN "refresh_token_digest" TEXT,
    ADD COLUMN "access_expires_at" TIMESTAMPTZ(6);

ALTER TABLE "sessions"
    ADD CONSTRAINT "sessions_token_digest_format_check"
        CHECK (
            char_length("token_digest") = 64
            AND "token_digest" !~ '[^0-9a-f]'
        ),
    ADD CONSTRAINT "sessions_platform_credentials_check"
        CHECK (
            (
                "platform" = 'WEB'
                AND "refresh_token_digest" IS NULL
                AND "access_expires_at" IS NULL
                AND "refresh_family_id" IS NULL
                AND "prior_token_digest" IS NULL
            )
            OR
            (
                "platform" = 'ANDROID'
                AND (
                    (
                        "refresh_token_digest" IS NOT NULL
                        AND "access_expires_at" IS NOT NULL
                        AND char_length("refresh_token_digest") = 64
                        AND "refresh_token_digest" !~ '[^0-9a-f]'
                        AND "refresh_token_digest" <> "token_digest"
                        AND "access_expires_at" <= "expires_at"
                    )
                    OR
                    (
                        "revoked_at" IS NOT NULL
                        AND "refresh_token_digest" IS NULL
                        AND "access_expires_at" IS NULL
                        AND "refresh_family_id" IS NULL
                        AND "prior_token_digest" IS NULL
                    )
                )
            )
        );

CREATE UNIQUE INDEX "sessions_refresh_token_digest_key"
    ON "sessions" ("refresh_token_digest");

COMMIT;
