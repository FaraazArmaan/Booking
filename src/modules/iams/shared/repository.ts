// IAMS repository — DB inserts/queries for the module. Pure data access.
//
// Transactions on neon-http: Drizzle's `db.transaction(cb)` is NOT
// supported on this driver — it throws "No transactions support in
// neon-http driver". The correct API is `db.batch([q1, q2, ...])` which
// queues an array of prebuilt queries and runs them as a single server-
// side transaction (Neon's `sql.transaction([...])` under the hood). Same
// atomicity (BEGIN/COMMIT on the server); no callback/sequential
// awaiting. Caller pre-computes everything (UUIDs, hashes) so each query
// is self-contained.
//
// Error translation: unique-violation on `users_email_uidx` becomes
// EmailAlreadyUsed. All other DB errors bubble unchanged — http.ts will
// log them and respond Internal.

import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { EmailAlreadyUsed } from './errors';
import {
  authMethods,
  sessions,
  tenantMemberships,
  tenants,
  users,
} from './schema';

// ─── insertSignupBundle ───────────────────────────────────────────
// The 5-row insert at the heart of signupAsOwner. Uses db.batch (Neon
// HTTP transaction): the 5 inserts are queued upfront and sent as one
// atomic BEGIN/COMMIT round-trip. All FKs resolve via pre-generated
// UUIDs the caller supplies.

export interface InsertSignupBundleArgs {
  // Pre-generated IDs (so each insert is self-contained inside the tx batch).
  userId: string;
  tenantId: string;
  membershipId: string;
  authMethodId: string;
  sessionId: string;

  // User fields.
  email: string;
  name: string;

  // Tenant fields.
  businessName: string;
  businessType: string;

  // Auth method fields (caller hashes the password before calling).
  secretHash: string;

  // Session fields (caller generates token + hashes it).
  tokenHash: string;
  sessionExpiresAt: Date;
  ip?: string | null;
  userAgent?: string | null;
}

export interface InsertSignupBundleResult {
  user: typeof users.$inferSelect;
  tenant: typeof tenants.$inferSelect;
  membership: typeof tenantMemberships.$inferSelect;
  authMethod: typeof authMethods.$inferSelect;
  session: typeof sessions.$inferSelect;
}

export async function insertSignupBundle(
  args: InsertSignupBundleArgs,
): Promise<InsertSignupBundleResult> {
  const insertUser = db
    .insert(users)
    .values({ id: args.userId, email: args.email, name: args.name })
    .returning();
  const insertTenant = db
    .insert(tenants)
    .values({
      id: args.tenantId,
      name: args.businessName,
      businessType: args.businessType,
    })
    .returning();
  const insertMembership = db
    .insert(tenantMemberships)
    .values({
      id: args.membershipId,
      userId: args.userId,
      tenantId: args.tenantId,
      role: 'owner',
    })
    .returning();
  const insertAuthMethod = db
    .insert(authMethods)
    .values({
      id: args.authMethodId,
      userId: args.userId,
      type: 'email',
      secretHash: args.secretHash,
    })
    .returning();
  const insertSession = db
    .insert(sessions)
    .values({
      id: args.sessionId,
      userId: args.userId,
      activeMembershipId: args.membershipId,
      tokenHash: args.tokenHash,
      expiresAt: args.sessionExpiresAt,
      ip: args.ip ?? null,
      userAgent: args.userAgent ?? null,
    })
    .returning();

  let results;
  try {
    results = await db.batch([
      insertUser,
      insertTenant,
      insertMembership,
      insertAuthMethod,
      insertSession,
    ] as const);
  } catch (err) {
    if (isEmailUniqueViolation(err)) {
      throw new EmailAlreadyUsed(args.email);
    }
    throw err;
  }

  const [userRows, tenantRows, membershipRows, authMethodRows, sessionRows] = results;
  const user = userRows[0];
  const tenant = tenantRows[0];
  const membership = membershipRows[0];
  const authMethod = authMethodRows[0];
  const session = sessionRows[0];
  if (!user || !tenant || !membership || !authMethod || !session) {
    throw new Error('insertSignupBundle: one or more inserts returned no row');
  }
  return { user, tenant, membership, authMethod, session };
}

// ─── Error inspection ─────────────────────────────────────────────
// Narrow check: 23505 (unique_violation) on the `users_email_uidx` index.
// A 23505 on a DIFFERENT constraint is a different bug — surfacing it as
// "email already used" would lie to the client. Fail loudly instead.

function isEmailUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; constraint?: unknown; constraint_name?: unknown; message?: unknown };
  if (e.code !== '23505') return false;
  const constraint =
    (typeof e.constraint === 'string' && e.constraint) ||
    (typeof e.constraint_name === 'string' && e.constraint_name) ||
    '';
  if (constraint === 'users_email_uidx') return true;
  // Fallback: some drivers don't surface `constraint` — sniff the message.
  if (typeof e.message === 'string' && e.message.includes('users_email_uidx')) return true;
  return false;
}

// ─── findUserByEmailLower (placeholder for Pass 2) ────────────────
// Exported for the seed-admin script's idempotency check (#15) and so the
// repository has a tested lookup primitive ready for Pass 2's signin.
// Case-insensitive — mirrors the unique index on lower(email).

export async function findUserByEmailLower(email: string) {
  const rows = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = lower(${email})`)
    .limit(1);
  return rows[0] ?? null;
}

// ─── findSessionByTokenHash ───────────────────────────────────────
// Looks up a live session row by the SHA256 of the cookie's raw token.
// Joins user + (optional) membership + (optional) tenant so callers
// don't have to make follow-up queries.
//
// "Live" = not expired. Sessions past expires_at are filtered out at
// the query layer so a stale cookie can't impersonate a recently
// expired session.
//
// Uses `db` directly (no tx) because this runs on every authenticated
// request — calling-side transactions would be wasteful overhead.

export interface SessionLookup {
  session: typeof sessions.$inferSelect;
  user: typeof users.$inferSelect;
  membership: typeof tenantMemberships.$inferSelect | null;
  tenant: typeof tenants.$inferSelect | null;
}

export async function findSessionByTokenHash(tokenHash: string): Promise<SessionLookup | null> {
  const rows = await db
    .select({
      session: sessions,
      user: users,
      membership: tenantMemberships,
      tenant: tenants,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(tenantMemberships, eq(tenantMemberships.id, sessions.activeMembershipId))
    .leftJoin(tenants, eq(tenants.id, tenantMemberships.tenantId))
    .where(sql`${sessions.tokenHash} = ${tokenHash} AND ${sessions.expiresAt} > now()`)
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    session: row.session,
    user: row.user,
    membership: row.membership ?? null,
    tenant: row.tenant ?? null,
  };
}
