// IAMS repository — DB inserts/queries for the module. Pure data access.
// All multi-row business operations are passed a `tx` (caller controls the
// transaction boundary, so a future caller can compose this with other
// repository calls in the same transaction).
//
// Why no `db.transaction` inside the repo: it would hide the transaction
// boundary from callers, making composition (e.g. "do signup AND emit an
// outbox event atomically") impossible without ripping the function apart.
//
// Error translation: unique-violation on `users_email_uidx` becomes
// EmailAlreadyUsed. All other DB errors bubble unchanged — http.ts will
// log them and respond Internal.

import { sql } from 'drizzle-orm';
import type { Tx } from '@/lib/db';
import { EmailAlreadyUsed } from './errors';
import {
  authMethods,
  sessions,
  tenantMemberships,
  tenants,
  users,
} from './schema';

// ─── insertSignupBundle ───────────────────────────────────────────
// The 5-row insert at the heart of signupAsOwner. Caller pre-generates
// all UUIDs so this can run inside Neon's HTTP transaction (which batches
// queries into one roundtrip and cannot chain RETURNING values).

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
  tx: Tx,
  args: InsertSignupBundleArgs,
): Promise<InsertSignupBundleResult> {
  try {
    const [user] = await tx
      .insert(users)
      .values({
        id: args.userId,
        email: args.email,
        name: args.name,
      })
      .returning();
    if (!user) throw new Error('insertSignupBundle: users insert returned no row');

    const [tenant] = await tx
      .insert(tenants)
      .values({
        id: args.tenantId,
        name: args.businessName,
        businessType: args.businessType,
      })
      .returning();
    if (!tenant) throw new Error('insertSignupBundle: tenants insert returned no row');

    const [membership] = await tx
      .insert(tenantMemberships)
      .values({
        id: args.membershipId,
        userId: args.userId,
        tenantId: args.tenantId,
        role: 'owner',
      })
      .returning();
    if (!membership) throw new Error('insertSignupBundle: memberships insert returned no row');

    const [authMethod] = await tx
      .insert(authMethods)
      .values({
        id: args.authMethodId,
        userId: args.userId,
        type: 'email',
        secretHash: args.secretHash,
      })
      .returning();
    if (!authMethod) throw new Error('insertSignupBundle: auth_methods insert returned no row');

    const [session] = await tx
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
    if (!session) throw new Error('insertSignupBundle: sessions insert returned no row');

    return { user, tenant, membership, authMethod, session };
  } catch (err) {
    if (isEmailUniqueViolation(err)) {
      throw new EmailAlreadyUsed(args.email);
    }
    throw err;
  }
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

export async function findUserByEmailLower(tx: Tx, email: string) {
  const rows = await tx
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = lower(${email})`)
    .limit(1);
  return rows[0] ?? null;
}
