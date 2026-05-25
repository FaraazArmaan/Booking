-- Module 1 — Sessions: server-side, revocable (D7).
-- Pins one TenantMembership per session (D13) — the active tenant scope.

CREATE TABLE sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    -- Nullable: admin sessions have no pinned tenant.
    active_membership_id uuid,
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    ip inet,
    user_agent text,
    created_at timestamptz NOT NULL DEFAULT now(),

    -- Composite FK: enforces that active_membership_id belongs to user_id.
    -- MATCH SIMPLE (default): if active_membership_id IS NULL, no check (admin OK).
    CONSTRAINT sessions_membership_belongs_to_user
        FOREIGN KEY (active_membership_id, user_id)
        REFERENCES tenant_memberships (id, user_id)
        ON DELETE CASCADE
);

CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_membership_idx ON sessions (active_membership_id);
-- Supports the periodic sweep of expired sessions.
CREATE INDEX sessions_expires_idx ON sessions (expires_at);
