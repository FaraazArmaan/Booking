-- Module 1 — TenantMembership: the User↔Tenant join, role-bearing (D2, D3).
-- One human can hold different roles at different tenants.

CREATE TABLE tenant_memberships (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    -- Nullable: admin memberships have no tenant. Non-admin must have one.
    -- RESTRICT: deleting a tenant with any memberships is blocked at the DB.
    tenant_id uuid REFERENCES tenants(id) ON DELETE RESTRICT,
    role text NOT NULL,
    joined_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT tenant_memberships_role_valid
        CHECK (role IN ('admin','owner','manager','employee','customer')),
    -- Admin iff null tenant.
    CONSTRAINT tenant_memberships_admin_or_tenant
        CHECK ((tenant_id IS NULL AND role = 'admin')
            OR (tenant_id IS NOT NULL AND role <> 'admin')),

    -- Composite uniqueness target referenced by sessions.active_membership_id
    -- (lets sessions enforce membership-belongs-to-user via composite FK).
    CONSTRAINT tenant_memberships_id_user_unique UNIQUE (id, user_id)
);

-- One membership per (user, tenant). NULLS NOT DISTINCT prevents two admin
-- rows for the same user.
CREATE UNIQUE INDEX tenant_memberships_user_tenant_uidx
    ON tenant_memberships (user_id, tenant_id)
    NULLS NOT DISTINCT;

CREATE INDEX tenant_memberships_tenant_idx ON tenant_memberships (tenant_id);
CREATE INDEX tenant_memberships_user_idx ON tenant_memberships (user_id);
