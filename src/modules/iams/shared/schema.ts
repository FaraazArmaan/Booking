// Module 1 (IAMS) schema. Mirrors db/migrations/0001-0006 (pre-Drizzle) line
// for line; drizzle-kit generate against this file must produce a SQL diff
// equivalent to the existing 6 raw-SQL migrations (verified in task #9).
//
// Columns: snake_case in DB (string arg), camelCase in TS (object key) —
// translation happens at the ORM layer per Foundation §3.

import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  jsonb,
  timestamp,
  inet,
  index,
  uniqueIndex,
  unique,
  check,
  foreignKey,
} from 'drizzle-orm/pg-core';

// ─── 0001: tenants ─────────────────────────────────────────────
export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  // Open-ended set ('store','doctor','restaurant',...); no CHECK so new
  // types don't require a schema change.
  businessType: text('business_type').notNull(),
  // Per-tenant feature flags, e.g. {"payments_enabled": false}.
  settingsJson: jsonb('settings_json').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ─── 0002: users ───────────────────────────────────────────────
// A human; no tenant_id, no role — those live on tenant_memberships (D2, D3).
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    phone: text('phone'),
    name: text('name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Email globally unique, case-insensitive.
    uniqueIndex('users_email_uidx').on(sql`lower(${table.email})`),
  ],
);

// ─── 0003: tenant_memberships ──────────────────────────────────
// The User↔Tenant join, role-bearing (D2, D3). One human can hold
// different roles at different tenants.
export const tenantMemberships = pgTable(
  'tenant_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Nullable: admin memberships have no tenant. Non-admin must have one.
    // RESTRICT: deleting a tenant with any memberships is blocked at the DB.
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'restrict' }),
    role: text('role').notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'tenant_memberships_role_valid',
      sql`${table.role} IN ('admin','owner','manager','employee','customer')`,
    ),
    // Admin iff null tenant.
    check(
      'tenant_memberships_admin_or_tenant',
      sql`(${table.tenantId} IS NULL AND ${table.role} = 'admin')
          OR (${table.tenantId} IS NOT NULL AND ${table.role} <> 'admin')`,
    ),
    // Composite uniqueness target referenced by sessions.active_membership_id
    // (lets sessions enforce membership-belongs-to-user via composite FK).
    unique('tenant_memberships_id_user_unique').on(table.id, table.userId),
    // One membership per (user, tenant). NULLS NOT DISTINCT prevents two
    // admin rows for the same user (both would have NULL tenant_id).
    // (Modeled as a UNIQUE constraint, not an index, because Drizzle 0.36
    // only exposes nullsNotDistinct on the constraint builder. Postgres
    // backs both with the same b-tree under the hood — pg_constraint shows
    // it as a constraint, pg_index shows the auto-created backing index.)
    unique('tenant_memberships_user_tenant_uidx')
      .on(table.userId, table.tenantId)
      .nullsNotDistinct(),
    index('tenant_memberships_tenant_idx').on(table.tenantId),
    index('tenant_memberships_user_idx').on(table.userId),
  ],
);

// ─── 0004: auth_methods ────────────────────────────────────────
// One row per (user, login method). A user may have several linked.
export const authMethods = pgTable(
  'auth_methods',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    // OAuth provider's stable user ID (Google's 'sub' claim). Null for password.
    providerUid: text('provider_uid'),
    // argon2id hash (D8). Null for OAuth methods.
    secretHash: text('secret_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('auth_methods_type_valid', sql`${table.type} IN ('email','google','phone')`),
    // Each row must carry the field appropriate to its type.
    check(
      'auth_methods_payload_matches_type',
      sql`
        (${table.type} = 'email'  AND ${table.secretHash} IS NOT NULL AND ${table.providerUid} IS NULL) OR
        (${table.type} = 'phone'  AND ${table.secretHash} IS NOT NULL AND ${table.providerUid} IS NULL) OR
        (${table.type} = 'google' AND ${table.providerUid} IS NOT NULL AND ${table.secretHash} IS NULL)
      `,
    ),
    // At most one method per type per user.
    uniqueIndex('auth_methods_user_type_uidx').on(table.userId, table.type),
    // No two users may share the same OAuth account.
    uniqueIndex('auth_methods_provider_uid_uidx')
      .on(table.type, table.providerUid)
      .where(sql`${table.providerUid} IS NOT NULL`),
    index('auth_methods_user_idx').on(table.userId),
  ],
);

// ─── 0005: sessions ────────────────────────────────────────────
// Server-side, revocable (D7). Pins one TenantMembership per session (D13).
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Nullable: admin sessions have no pinned tenant.
    activeMembershipId: uuid('active_membership_id'),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Composite FK: enforces active_membership_id belongs to user_id.
    // MATCH SIMPLE (default): if active_membership_id IS NULL, no check (admin OK).
    foreignKey({
      name: 'sessions_membership_belongs_to_user',
      columns: [table.activeMembershipId, table.userId],
      foreignColumns: [tenantMemberships.id, tenantMemberships.userId],
    }).onDelete('cascade'),
    index('sessions_user_idx').on(table.userId),
    index('sessions_membership_idx').on(table.activeMembershipId),
    // Supports the periodic sweep of expired sessions.
    index('sessions_expires_idx').on(table.expiresAt),
  ],
);

// ─── 0006: persons ─────────────────────────────────────────────
// Placeholder for the Hybrid customer model (O1). Empty and unused
// until O1 resolves. If Hybrid wins, users gains a person_id FK here.
export const persons = pgTable('persons', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email'),
  phone: text('phone'),
  name: text('name'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
