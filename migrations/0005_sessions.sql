-- Module 1 — Sessions: server-side, revocable (D7).
-- Raw token is sent as a cookie; only its hash lives here.

CREATE TABLE sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    ip inet,
    user_agent text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sessions_user_idx ON sessions (user_id);
-- Supports the periodic sweep of expired sessions.
CREATE INDEX sessions_expires_idx ON sessions (expires_at);
