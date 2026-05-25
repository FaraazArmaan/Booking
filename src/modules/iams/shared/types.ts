// IAMS public domain types. What leaves the module facade.
//
// Wire shape (camelCase) per Foundation §3. The DB layer's snake_case
// translation is invisible here — service consumers see only this.

import type {
  authMethods,
  sessions,
  tenantMemberships,
  tenants,
  users,
} from './schema';

// ─── BusinessType (D1 / signup form dropdown) ─────────────────
// Closed enum at the Zod layer; column stays open `text` so adding a new
// value is a Zod constant edit, no migration.
export const BUSINESS_TYPES = [
  'store',
  'doctor',
  'restaurant',
  'salon',
  'other',
] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

// ─── Row aliases ─────────────────────────────────────────────────
// Re-export the row shapes the facade returns. Keeps callers from having
// to reach into shared/schema directly (D14 — the schema is internal).
export type User = typeof users.$inferSelect;
export type Tenant = typeof tenants.$inferSelect;
export type TenantMembership = typeof tenantMemberships.$inferSelect;
export type AuthMethod = typeof authMethods.$inferSelect;
export type Session = typeof sessions.$inferSelect;

// ─── signupAsOwner ───────────────────────────────────────────────

export interface SignupAsOwnerInput {
  email: string;
  password: string;
  name: string;
  businessName: string;
  businessType: BusinessType;
}

/** What signupAsOwner hands back to the route adapter.
 *
 * `session` is metadata only (id + expiresAt). The raw token is set on the
 * response cookie by the route adapter; it never appears in this object.
 * L2 invariant: no secrets in the JSON body.
 *
 * `rawToken` is returned separately so the route adapter can set the
 * cookie. Tests can read it to make assertions. It must NOT be included
 * when the route serializes the response body.
 */
export interface SignupAsOwnerResult {
  user: User;
  tenant: Tenant;
  membership: TenantMembership;
  session: {
    id: string;
    expiresAt: Date;
  };
  rawToken: string;
}
