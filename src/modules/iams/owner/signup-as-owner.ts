// signupAsOwner — Module 1's single Pass-1 public capability (D15).
//
// Flow:
//   1. Zod-validate input shape (cheap reject).
//   2. policies.assertPasswordStrength (cheap reject; reused by Pass 2 signin).
//   3. canPerform(me=null, {kind:'signup'}) — anonymous endpoint, returns true.
//   4. Pre-compute everything the DB will need (UUIDs, password hash,
//      session token + hash, expiry). Done outside the tx so the
//      ~100ms argon2id doesn't hold an HTTP transaction open.
//   5. db.transaction(insertSignupBundle) — 5 inserts, one HTTP roundtrip,
//      atomic.
//   6. Return {user, tenant, membership, session, rawToken}.
//      `rawToken` is for the route adapter to set the cookie. It MUST NOT
//      appear in the JSON body (L2).

import { randomUUID } from 'node:crypto';
import { hash as argonHash } from '@node-rs/argon2';
import { z } from 'zod';
import { db } from '@/lib/db';
import { ForbiddenError } from '@/lib/errors';
import {
  generateToken,
  hashToken,
  SESSION_DURATION_MS,
} from '@/lib/session';
import {
  assertPasswordStrength,
  canPerform,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '../shared/policies';
import { insertSignupBundle } from '../shared/repository';
import { BUSINESS_TYPES, type SignupAsOwnerResult } from '../shared/types';

// ─── Zod input schema (route adapter calls .parse on the body) ───
// Schema is exported so the route handler and tests share one source.
// Strings are trimmed and (for email) lowercased before reaching the DB —
// the unique index is on lower(email) but a normalized form keeps the row
// itself predictable.

export const signupAsOwnerSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email({ message: 'Enter a valid email address.' })
    .max(254, 'Email is too long.'),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`)
    .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`),
  name: z.string().trim().min(1, 'Name is required.').max(120),
  businessName: z.string().trim().min(1, 'Business name is required.').max(120),
  businessType: z.enum(BUSINESS_TYPES),
});

export type SignupAsOwnerInput = z.infer<typeof signupAsOwnerSchema>;

// ─── Optional context the route may pass (ip, user-agent for the session row) ──
export interface SignupAsOwnerContext {
  ip?: string | null;
  userAgent?: string | null;
}

// ─── The service ─────────────────────────────────────────────────

export async function signupAsOwner(
  rawInput: unknown,
  ctx: SignupAsOwnerContext = {},
): Promise<SignupAsOwnerResult> {
  // 1. Validate shape. Zod throws ZodError → withErrorHandling translates to 400.
  const input = signupAsOwnerSchema.parse(rawInput);

  // 2. Strength rule. Throws WeakPassword on failure.
  assertPasswordStrength(input.password);

  // 3. Authorization (anonymous endpoint; this is the seam Pass 3+ will tighten).
  if (!canPerform(null, { kind: 'signup' })) {
    throw new ForbiddenError('Signup is not permitted.');
  }

  // 4. Pre-compute. All CPU work outside the tx.
  const userId = randomUUID();
  const tenantId = randomUUID();
  const membershipId = randomUUID();
  const authMethodId = randomUUID();
  const sessionId = randomUUID();

  // argon2id with @node-rs defaults (OWASP-compliant: m=19MiB, t=2, p=1).
  const secretHash = await argonHash(input.password);

  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  const sessionExpiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  // 5. The atomic insert. Throws EmailAlreadyUsed on the lower(email) clash.
  const bundle = await db.transaction(async (tx) =>
    insertSignupBundle(tx, {
      userId,
      tenantId,
      membershipId,
      authMethodId,
      sessionId,
      email: input.email,
      name: input.name,
      businessName: input.businessName,
      businessType: input.businessType,
      secretHash,
      tokenHash,
      sessionExpiresAt,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    }),
  );

  // 6. Return public result. `session` is metadata only; `rawToken` is for
  //    the cookie and is intentionally separate from the session object so
  //    the route's JSON serializer cannot accidentally include it.
  return {
    user: bundle.user,
    tenant: bundle.tenant,
    membership: bundle.membership,
    session: {
      id: bundle.session.id,
      expiresAt: bundle.session.expiresAt,
    },
    rawToken,
  };
}
