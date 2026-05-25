// Single source of truth for authorization decisions (D17 / L3).
//
// Both UI and service import `canPerform(me, action)`:
//   - UI uses it to HIDE role-gated elements (never grey out — leaks existence).
//   - Service uses it as an authoritative gate; throws ForbiddenError on false.
//
// Two consumers of one function = no drift between "what UI renders" and
// "what the API allows." The service is authoritative; UI gating is decoration.
//
// `Me` is what /api/v1/auth/me returns (defined here so policies have a stable
// input shape regardless of how me() is built later).

import { WeakPassword } from './errors';

// ─── The authenticated subject ────────────────────────────────────
// Anonymous = `null`. Authenticated = a User + their pinned membership.
// `null` membership inside an authenticated `Me` means an admin session
// (admin memberships have no tenant; tenantId is null by D3 + schema check).
export type Me =
  | null
  | {
      userId: string;
      activeMembership: {
        id: string;
        tenantId: string | null;
        role: 'admin' | 'owner' | 'manager' | 'employee' | 'customer';
      } | null;
    };

// ─── Action catalog ───────────────────────────────────────────────
// Grow this union as new capabilities ship. Each new capability MUST add
// itself here AND a branch in canPerform — otherwise it cannot be
// authorized at all.
export type Action =
  | { kind: 'signup' };
// Future passes will add:
//   | { kind: 'signin' }
//   | { kind: 'switchTenant'; targetMembershipId: string }
//   | { kind: 'admin.listAllTenants' }
//   | { kind: 'admin.removeMember'; targetUserId: string }
//   | ...

// ─── The decision ─────────────────────────────────────────────────

/**
 * The single authorization function.
 *
 * Returns true if `me` is allowed to perform `action`. Throws nothing —
 * pure decision. Service code converts `false` into a `ForbiddenError`;
 * UI code converts it into "don't render."
 */
export function canPerform(me: Me, action: Action): boolean {
  switch (action.kind) {
    case 'signup':
      // Anonymous endpoint. Authenticated users signing up is also fine
      // (they're creating a second account for someone else); the route
      // doesn't gate it. If you want to forbid it, change to: return me === null.
      return true;
  }
}

// ─── Password strength (Pass 1 default; revise here, not at call sites) ──
// Per architect decision 2026-05-25: length-only, no complexity rules.
// Modern NIST guidance — length + argon2id beats character-class rules for
// real-world security and is meaningfully better UX.
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * Throws WeakPassword if `plaintext` fails policy. Otherwise returns silently.
 * Throw-based on purpose: every failure path in services throws an AppError
 * subclass (Foundation §4 — no Result types, no nullable returns).
 */
export function assertPasswordStrength(plaintext: string): void {
  if (typeof plaintext !== 'string') {
    throw new WeakPassword('Password must be a string.');
  }
  if (plaintext.length < PASSWORD_MIN_LENGTH) {
    throw new WeakPassword(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  if (plaintext.length > PASSWORD_MAX_LENGTH) {
    throw new WeakPassword(`Password must be at most ${PASSWORD_MAX_LENGTH} characters.`);
  }
}
