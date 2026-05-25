-- Module 1 — Users: single table for all roles (D2).
-- Hard tenant isolation (D3) is enforced via tenant_id on every row.

CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- Nullable: admins are platform staff and don't belong to a tenant.
    -- RESTRICT prevents tenant deletion from silently wiping users.
    tenant_id uuid REFERENCES tenants(id) ON DELETE RESTRICT,
    email text NOT NULL,
    phone text,
    name text NOT NULL,
    role text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),

    -- CHECK over ENUM: easier to evolve the role list later.
    CONSTRAINT users_role_valid
        CHECK (role IN ('admin','owner','manager','employee','customer')),
    -- Handoff invariant: tenant_id null only for admin.
    CONSTRAINT users_admin_or_tenant
        CHECK (tenant_id IS NOT NULL OR role = 'admin')
);

-- Email unique per tenant, case-insensitive.
-- NULLS NOT DISTINCT extends uniqueness across admins (tenant_id IS NULL).
CREATE UNIQUE INDEX users_tenant_email_uidx
    ON users (tenant_id, lower(email))
    NULLS NOT DISTINCT;

-- D3: every user query filters by tenant_id.
CREATE INDEX users_tenant_idx ON users (tenant_id);
