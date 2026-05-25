-- Module 1 invariant battery. Each test runs in its own transaction and
-- rolls back, so the file is rerunnable and order-independent.
--
-- Convention:
--   PASS  ⇒ raises NOTICE 'PASS: <name>'
--   FAIL  ⇒ raises EXCEPTION 'FAIL: <name> — <reason>'
-- Negative tests assert the expected SQLSTATE; a missing rejection is FAIL.
--
-- Run: psql "$NEON_DEV_URL" -v ON_ERROR_STOP=1 -f migrations/tests/invariants.sql

\set ON_ERROR_STOP on
\timing off

-- =============================================================
-- TENANTS
-- =============================================================

-- 01 — tenants.name NOT NULL is enforced
BEGIN;
DO $$ BEGIN
    BEGIN
        INSERT INTO tenants (name, business_type) VALUES (NULL, 'store');
        RAISE EXCEPTION 'FAIL: 01_tenants_name_not_null — NULL name was accepted';
    EXCEPTION WHEN not_null_violation THEN
        RAISE NOTICE 'PASS: 01_tenants_name_not_null';
    END;
END $$;
ROLLBACK;

-- 02 — tenants.settings_json defaults to {}
BEGIN;
DO $$
DECLARE v jsonb;
BEGIN
    INSERT INTO tenants (name, business_type) VALUES ('t', 'store') RETURNING settings_json INTO v;
    IF v = '{}'::jsonb THEN
        RAISE NOTICE 'PASS: 02_tenants_settings_default_empty';
    ELSE
        RAISE EXCEPTION 'FAIL: 02_tenants_settings_default_empty — got %', v;
    END IF;
END $$;
ROLLBACK;

-- =============================================================
-- USERS
-- =============================================================

-- 03 — users.email globally unique (case-insensitive)
BEGIN;
DO $$ BEGIN
    INSERT INTO users (email, name) VALUES ('Alice@x.com', 'Alice');
    BEGIN
        INSERT INTO users (email, name) VALUES ('alice@X.COM', 'Alice2');
        RAISE EXCEPTION 'FAIL: 03_users_email_unique_ci — duplicate (case-folded) accepted';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'PASS: 03_users_email_unique_ci';
    END;
END $$;
ROLLBACK;

-- 04 — users.name NOT NULL
BEGIN;
DO $$ BEGIN
    BEGIN
        INSERT INTO users (email, name) VALUES ('x@y.z', NULL);
        RAISE EXCEPTION 'FAIL: 04_users_name_not_null';
    EXCEPTION WHEN not_null_violation THEN
        RAISE NOTICE 'PASS: 04_users_name_not_null';
    END;
END $$;
ROLLBACK;

-- 05 — users.id auto-generated as uuid
BEGIN;
DO $$
DECLARE v uuid;
BEGIN
    INSERT INTO users (email, name) VALUES ('u@x.com', 'U') RETURNING id INTO v;
    IF v IS NULL THEN RAISE EXCEPTION 'FAIL: 05_users_id_autogen — null id'; END IF;
    RAISE NOTICE 'PASS: 05_users_id_autogen';
END $$;
ROLLBACK;

-- =============================================================
-- TENANT_MEMBERSHIPS
-- =============================================================

-- 06 — role CHECK rejects unknown role
BEGIN;
DO $$
DECLARE t uuid; u uuid;
BEGIN
    INSERT INTO tenants (name, business_type) VALUES ('t','store') RETURNING id INTO t;
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    BEGIN
        INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, t, 'wizard');
        RAISE EXCEPTION 'FAIL: 06_membership_role_check — bad role accepted';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: 06_membership_role_check';
    END;
END $$;
ROLLBACK;

-- 07 — non-admin with NULL tenant rejected (admin-iff-null, half 1)
BEGIN;
DO $$
DECLARE u uuid;
BEGIN
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    BEGIN
        INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, NULL, 'owner');
        RAISE EXCEPTION 'FAIL: 07_membership_nonadmin_needs_tenant';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: 07_membership_nonadmin_needs_tenant';
    END;
END $$;
ROLLBACK;

-- 08 — admin with non-NULL tenant rejected (admin-iff-null, half 2)
BEGIN;
DO $$
DECLARE t uuid; u uuid;
BEGIN
    INSERT INTO tenants (name, business_type) VALUES ('t','store') RETURNING id INTO t;
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    BEGIN
        INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, t, 'admin');
        RAISE EXCEPTION 'FAIL: 08_membership_admin_no_tenant';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: 08_membership_admin_no_tenant';
    END;
END $$;
ROLLBACK;

-- 09 — UNIQUE(user_id, tenant_id) NULLS NOT DISTINCT: two admin rows for same user rejected
BEGIN;
DO $$
DECLARE u uuid;
BEGIN
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, NULL, 'admin');
    BEGIN
        INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, NULL, 'admin');
        RAISE EXCEPTION 'FAIL: 09_admin_unique_per_user — two admin rows for same user accepted';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'PASS: 09_admin_unique_per_user';
    END;
END $$;
ROLLBACK;

-- 10 — happy path: one user, two tenants, two memberships
BEGIN;
DO $$
DECLARE t1 uuid; t2 uuid; u uuid; cnt int;
BEGIN
    INSERT INTO tenants (name, business_type) VALUES ('shopA','store') RETURNING id INTO t1;
    INSERT INTO tenants (name, business_type) VALUES ('shopB','store') RETURNING id INTO t2;
    INSERT INTO users (email,name) VALUES ('multi@x.com','M') RETURNING id INTO u;
    INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, t1, 'owner');
    INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, t2, 'manager');
    SELECT count(*) INTO cnt FROM tenant_memberships WHERE user_id = u;
    IF cnt = 2 THEN
        RAISE NOTICE 'PASS: 10_one_user_many_tenants';
    ELSE
        RAISE EXCEPTION 'FAIL: 10_one_user_many_tenants — got % rows', cnt;
    END IF;
END $$;
ROLLBACK;

-- 11 — same (user, tenant) pair rejected (no duplicate membership)
BEGIN;
DO $$
DECLARE t uuid; u uuid;
BEGIN
    INSERT INTO tenants (name, business_type) VALUES ('t','store') RETURNING id INTO t;
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, t, 'owner');
    BEGIN
        INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, t, 'manager');
        RAISE EXCEPTION 'FAIL: 11_one_membership_per_user_tenant';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'PASS: 11_one_membership_per_user_tenant';
    END;
END $$;
ROLLBACK;

-- 12 — tenant deletion RESTRICTed by memberships
BEGIN;
DO $$
DECLARE t uuid; u uuid;
BEGIN
    INSERT INTO tenants (name, business_type) VALUES ('t','store') RETURNING id INTO t;
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, t, 'owner');
    BEGIN
        DELETE FROM tenants WHERE id = t;
        RAISE EXCEPTION 'FAIL: 12_tenant_delete_restricted — tenant with memberships was deleted';
    EXCEPTION WHEN foreign_key_violation THEN
        RAISE NOTICE 'PASS: 12_tenant_delete_restricted';
    END;
END $$;
ROLLBACK;

-- 13 — user deletion cascades memberships
BEGIN;
DO $$
DECLARE t uuid; u uuid; cnt int;
BEGIN
    INSERT INTO tenants (name, business_type) VALUES ('t','store') RETURNING id INTO t;
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, t, 'owner');
    DELETE FROM users WHERE id = u;
    SELECT count(*) INTO cnt FROM tenant_memberships WHERE user_id = u;
    IF cnt = 0 THEN
        RAISE NOTICE 'PASS: 13_user_delete_cascades_memberships';
    ELSE
        RAISE EXCEPTION 'FAIL: 13_user_delete_cascades_memberships — % rows survived', cnt;
    END IF;
END $$;
ROLLBACK;

-- =============================================================
-- AUTH_METHODS
-- =============================================================

-- 14 — type CHECK rejects unknown type
BEGIN;
DO $$
DECLARE u uuid;
BEGIN
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    BEGIN
        INSERT INTO auth_methods (user_id, type, secret_hash) VALUES (u, 'magic', 'h');
        RAISE EXCEPTION 'FAIL: 14_authmethod_type_check';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: 14_authmethod_type_check';
    END;
END $$;
ROLLBACK;

-- 15 — email type requires secret_hash, forbids provider_uid
BEGIN;
DO $$
DECLARE u uuid;
BEGIN
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    BEGIN
        INSERT INTO auth_methods (user_id, type, provider_uid) VALUES (u, 'email', 'goog-sub-1');
        RAISE EXCEPTION 'FAIL: 15_authmethod_email_payload';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: 15_authmethod_email_payload';
    END;
END $$;
ROLLBACK;

-- 16 — google type requires provider_uid, forbids secret_hash
BEGIN;
DO $$
DECLARE u uuid;
BEGIN
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    BEGIN
        INSERT INTO auth_methods (user_id, type, secret_hash) VALUES (u, 'google', 'h');
        RAISE EXCEPTION 'FAIL: 16_authmethod_google_payload';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: 16_authmethod_google_payload';
    END;
END $$;
ROLLBACK;

-- 17 — same google provider_uid cannot bind to two users
BEGIN;
DO $$
DECLARE u1 uuid; u2 uuid;
BEGIN
    INSERT INTO users (email,name) VALUES ('a@x.com','A') RETURNING id INTO u1;
    INSERT INTO users (email,name) VALUES ('b@x.com','B') RETURNING id INTO u2;
    INSERT INTO auth_methods (user_id, type, provider_uid) VALUES (u1, 'google', 'goog-sub-1');
    BEGIN
        INSERT INTO auth_methods (user_id, type, provider_uid) VALUES (u2, 'google', 'goog-sub-1');
        RAISE EXCEPTION 'FAIL: 17_authmethod_provider_uid_unique';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'PASS: 17_authmethod_provider_uid_unique';
    END;
END $$;
ROLLBACK;

-- 18 — at most one auth method per (user, type)
BEGIN;
DO $$
DECLARE u uuid;
BEGIN
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    INSERT INTO auth_methods (user_id, type, secret_hash) VALUES (u, 'email', 'h1');
    BEGIN
        INSERT INTO auth_methods (user_id, type, secret_hash) VALUES (u, 'email', 'h2');
        RAISE EXCEPTION 'FAIL: 18_authmethod_one_per_type';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'PASS: 18_authmethod_one_per_type';
    END;
END $$;
ROLLBACK;

-- 19 — user deletion cascades auth_methods
BEGIN;
DO $$
DECLARE u uuid; cnt int;
BEGIN
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    INSERT INTO auth_methods (user_id, type, secret_hash) VALUES (u, 'email', 'h');
    DELETE FROM users WHERE id = u;
    SELECT count(*) INTO cnt FROM auth_methods WHERE user_id = u;
    IF cnt = 0 THEN
        RAISE NOTICE 'PASS: 19_user_delete_cascades_authmethods';
    ELSE
        RAISE EXCEPTION 'FAIL: 19_user_delete_cascades_authmethods';
    END IF;
END $$;
ROLLBACK;

-- =============================================================
-- SESSIONS
-- =============================================================

-- 20 — token_hash uniqueness
BEGIN;
DO $$
DECLARE u uuid;
BEGIN
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (u, 'tok', now() + interval '1 day');
    BEGIN
        INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (u, 'tok', now() + interval '1 day');
        RAISE EXCEPTION 'FAIL: 20_session_token_unique';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'PASS: 20_session_token_unique';
    END;
END $$;
ROLLBACK;

-- 21 — admin session with NULL active_membership_id is accepted
BEGIN;
DO $$
DECLARE u uuid; sid uuid;
BEGIN
    INSERT INTO users (email,name) VALUES ('admin@x.com','A') RETURNING id INTO u;
    INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, NULL, 'admin');
    INSERT INTO sessions (user_id, token_hash, expires_at)
        VALUES (u, 'tok', now() + interval '1 day') RETURNING id INTO sid;
    IF sid IS NULL THEN RAISE EXCEPTION 'FAIL: 21_admin_session_null_membership'; END IF;
    RAISE NOTICE 'PASS: 21_admin_session_null_membership';
END $$;
ROLLBACK;

-- 22 — composite FK: cannot pin a session to another user's membership
BEGIN;
DO $$
DECLARE t uuid; u1 uuid; u2 uuid; m_of_u2 uuid;
BEGIN
    INSERT INTO tenants (name, business_type) VALUES ('t','store') RETURNING id INTO t;
    INSERT INTO users (email,name) VALUES ('a@x.com','A') RETURNING id INTO u1;
    INSERT INTO users (email,name) VALUES ('b@x.com','B') RETURNING id INTO u2;
    INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u2, t, 'owner') RETURNING id INTO m_of_u2;
    BEGIN
        INSERT INTO sessions (user_id, active_membership_id, token_hash, expires_at)
            VALUES (u1, m_of_u2, 'tok', now() + interval '1 day');
        RAISE EXCEPTION 'FAIL: 22_session_cross_user_membership — composite FK did not reject';
    EXCEPTION WHEN foreign_key_violation THEN
        RAISE NOTICE 'PASS: 22_session_cross_user_membership';
    END;
END $$;
ROLLBACK;

-- 23 — happy path: pin own membership succeeds
BEGIN;
DO $$
DECLARE t uuid; u uuid; m uuid; sid uuid;
BEGIN
    INSERT INTO tenants (name, business_type) VALUES ('t','store') RETURNING id INTO t;
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, t, 'owner') RETURNING id INTO m;
    INSERT INTO sessions (user_id, active_membership_id, token_hash, expires_at)
        VALUES (u, m, 'tok', now() + interval '1 day') RETURNING id INTO sid;
    IF sid IS NULL THEN RAISE EXCEPTION 'FAIL: 23_session_pin_own_membership'; END IF;
    RAISE NOTICE 'PASS: 23_session_pin_own_membership';
END $$;
ROLLBACK;

-- 24 — membership deletion cascades sessions
BEGIN;
DO $$
DECLARE t uuid; u uuid; m uuid; cnt int;
BEGIN
    INSERT INTO tenants (name, business_type) VALUES ('t','store') RETURNING id INTO t;
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    INSERT INTO tenant_memberships (user_id, tenant_id, role) VALUES (u, t, 'owner') RETURNING id INTO m;
    INSERT INTO sessions (user_id, active_membership_id, token_hash, expires_at)
        VALUES (u, m, 'tok', now() + interval '1 day');
    DELETE FROM tenant_memberships WHERE id = m;
    SELECT count(*) INTO cnt FROM sessions WHERE active_membership_id = m;
    IF cnt = 0 THEN
        RAISE NOTICE 'PASS: 24_membership_delete_cascades_sessions';
    ELSE
        RAISE EXCEPTION 'FAIL: 24_membership_delete_cascades_sessions';
    END IF;
END $$;
ROLLBACK;

-- 25 — user deletion cascades sessions
BEGIN;
DO $$
DECLARE u uuid; cnt int;
BEGIN
    INSERT INTO users (email,name) VALUES ('u@x.com','U') RETURNING id INTO u;
    INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (u, 'tok', now() + interval '1 day');
    DELETE FROM users WHERE id = u;
    SELECT count(*) INTO cnt FROM sessions WHERE user_id = u;
    IF cnt = 0 THEN
        RAISE NOTICE 'PASS: 25_user_delete_cascades_sessions';
    ELSE
        RAISE EXCEPTION 'FAIL: 25_user_delete_cascades_sessions';
    END IF;
END $$;
ROLLBACK;

\echo '=== Invariant battery complete. Grep NOTICEs above for PASS lines. ==='
