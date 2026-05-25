// IAMS module facade (D14).
//
// THIS FILE IS THE ONLY PUBLIC SURFACE OF THIS MODULE.
// Cross-module imports MUST go through here. Reaching into shared/, owner/,
// or any other internal path from outside the module is a layering violation.
//
// Pass 1 (D15 — signupAsOwner-first) ships exactly ONE capability. The 11
// capabilities listed in handoff.md §Module 1 exist as internal building
// blocks; the facade exports only what's actually shipped end-to-end.
//
// Pass 2 will add: signin, signinWithGoogle, signout, me, switchTenant.
// Pass 3+ adds admin capabilities. Each pass extends this file — never
// bypasses it.

export {
  signupAsOwner,
  signupAsOwnerSchema,
  type SignupAsOwnerInput,
  type SignupAsOwnerContext,
} from './owner/signup-as-owner';

export type { SignupAsOwnerResult, BusinessType } from './shared/types';
export { BUSINESS_TYPES } from './shared/types';

// Session read — no auth/role check, just "who is the current request."
// Pass 2's me() will be a thin wrapper around this with role-shaped output.
export { getSession, type CurrentSession } from './shared/get-session';
