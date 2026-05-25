-- Module 1 — Users: global human identity.
-- No tenant_id, no role — those live on tenant_memberships (D2, D3).

CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL,
    phone text,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Email globally unique, case-insensitive.
CREATE UNIQUE INDEX users_email_uidx ON users (lower(email));
