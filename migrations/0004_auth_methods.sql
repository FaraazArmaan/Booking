-- Module 1 — AuthMethods: one row per (user, login method).
-- A user may have several methods linked (email + google, etc.).

CREATE TABLE auth_methods (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type text NOT NULL,
    -- OAuth provider's stable user ID (Google's 'sub' claim). Null for password.
    provider_uid text,
    -- argon2id hash (D8). Null for OAuth methods.
    secret_hash text,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT auth_methods_type_valid
        CHECK (type IN ('email','google','phone')),
    -- Each row must carry the field appropriate to its type.
    CONSTRAINT auth_methods_payload_matches_type CHECK (
        (type = 'email'  AND secret_hash IS NOT NULL AND provider_uid IS NULL) OR
        (type = 'phone'  AND secret_hash IS NOT NULL AND provider_uid IS NULL) OR
        (type = 'google' AND provider_uid IS NOT NULL AND secret_hash IS NULL)
    )
);

-- At most one method per type per user.
CREATE UNIQUE INDEX auth_methods_user_type_uidx
    ON auth_methods (user_id, type);

-- No two users may share the same OAuth account.
CREATE UNIQUE INDEX auth_methods_provider_uid_uidx
    ON auth_methods (type, provider_uid)
    WHERE provider_uid IS NOT NULL;

CREATE INDEX auth_methods_user_idx ON auth_methods (user_id);
