-- Module 1 — Tenants: one row per client business.

CREATE TABLE tenants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    -- Open-ended set ('store','doctor','restaurant',...); no CHECK so new
    -- types don't require a schema change.
    business_type text NOT NULL,
    -- Per-tenant feature flags, e.g. {"payments_enabled": false}.
    settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);
