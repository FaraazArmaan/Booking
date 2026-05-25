// getSession — read the request's session cookie, verify its signature,
// hash the token, and return the matching live (user + session + membership
// + tenant) bundle. Null if no cookie, bad signature, or expired session.
//
// Used by:
//   - Placeholder owner dashboard (Pass 1)
//   - me() endpoint (Pass 2)
//   - Every server-side authorization check that needs `me`
//
// This is read-only, has no role check, and never throws — callers decide
// what to do with `null` (redirect, 401, render anonymous UI).

import { hashToken, readSessionCookie } from '@/lib/session';
import { findSessionByTokenHash, type SessionLookup } from './repository';

export type CurrentSession = SessionLookup | null;

export async function getSession(): Promise<CurrentSession> {
  const rawToken = await readSessionCookie();
  if (!rawToken) return null;
  return findSessionByTokenHash(hashToken(rawToken));
}
