// Test + seed-script factories. Single source of truth for "build a valid
// X" — used by Vitest integration tests AND scripts/seed-admin.ts so
// production seeds and test fixtures can't drift.
//
// Style:
//   - Every factory is async, takes optional `overrides` and returns the
//     inserted row.
//   - Defaults use a counter+timestamp to avoid collisions across parallel
//     test invocations.
//   - Password hashing here is real (argon2id). Tests that don't care about
//     the hash should pass `secretHash` directly or skip auth_method factory.

import { hash } from '@node-rs/argon2';
import { db } from './db';
import { generateToken, hashToken, SESSION_DURATION_MS } from './session';
import {
  authMethods,
  sessions,
  tenantMemberships,
  tenants,
  users,
} from '@/modules/iams/shared/schema';

let seq = 0;
const uniq = () => `${Date.now()}-${++seq}`;

// ─── Tenants ───────────────────────────────────────────────────

export type MakeTenantOverrides = Partial<typeof tenants.$inferInsert>;

export async function makeTenant(overrides: MakeTenantOverrides = {}) {
  const [row] = await db
    .insert(tenants)
    .values({
      name: `Shop ${uniq()}`,
      businessType: 'store',
      ...overrides,
    })
    .returning();
  if (!row) throw new Error('makeTenant: insert returned no row');
  return row;
}

// ─── Users ─────────────────────────────────────────────────────

export type MakeUserOverrides = Partial<typeof users.$inferInsert>;

export async function makeUser(overrides: MakeUserOverrides = {}) {
  const [row] = await db
    .insert(users)
    .values({
      email: `user-${uniq()}@example.com`,
      name: 'Test User',
      ...overrides,
    })
    .returning();
  if (!row) throw new Error('makeUser: insert returned no row');
  return row;
}

// ─── Memberships ───────────────────────────────────────────────

export type MakeMembershipOverrides = Partial<typeof tenantMemberships.$inferInsert>;

export async function makeMembership(
  required: { userId: string; tenantId: string | null; role: string },
  overrides: MakeMembershipOverrides = {},
) {
  const [row] = await db
    .insert(tenantMemberships)
    .values({ ...required, ...overrides })
    .returning();
  if (!row) throw new Error('makeMembership: insert returned no row');
  return row;
}

// ─── Auth methods (passwords hashed for real) ──────────────────

/** Hash a plaintext password with argon2id. Library defaults are OWASP-compliant. */
export async function hashPassword(plaintext: string): Promise<string> {
  return hash(plaintext);
}

export async function makeEmailAuthMethod(userId: string, plaintextPassword = 'Passw0rd!') {
  const secretHash = await hashPassword(plaintextPassword);
  const [row] = await db
    .insert(authMethods)
    .values({ userId, type: 'email', secretHash })
    .returning();
  if (!row) throw new Error('makeEmailAuthMethod: insert returned no row');
  return row;
}

// ─── Sessions ──────────────────────────────────────────────────

export interface MakeSessionResult {
  /** The row inserted into sessions. */
  row: typeof sessions.$inferSelect;
  /** The raw token (NOT stored anywhere — return it to test callers only). */
  rawToken: string;
}

export async function makeSession(args: {
  userId: string;
  activeMembershipId?: string | null;
  expiresAt?: Date;
}): Promise<MakeSessionResult> {
  const rawToken = generateToken();
  const [row] = await db
    .insert(sessions)
    .values({
      userId: args.userId,
      activeMembershipId: args.activeMembershipId ?? null,
      tokenHash: hashToken(rawToken),
      expiresAt: args.expiresAt ?? new Date(Date.now() + SESSION_DURATION_MS),
    })
    .returning();
  if (!row) throw new Error('makeSession: insert returned no row');
  return { row, rawToken };
}

// ─── Composites ────────────────────────────────────────────────

/**
 * One-shot "an admin exists" factory. Builds User + admin TenantMembership
 * (tenant_id NULL) + email AuthMethod. Used by scripts/seed-admin.ts.
 */
export async function makeAdmin(args: { email: string; name: string; password: string }) {
  const user = await makeUser({ email: args.email, name: args.name });
  const membership = await makeMembership({
    userId: user.id,
    tenantId: null,
    role: 'admin',
  });
  const authMethod = await makeEmailAuthMethod(user.id, args.password);
  return { user, membership, authMethod };
}
