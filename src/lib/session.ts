// Session cookie + token helpers (Foundation §3, D7).
//
// Wire model:
//   - `token` is 32 random bytes (base64url) — opaque to the client.
//   - DB stores SHA256(token) in sessions.token_hash; the raw token never
//     touches storage.
//   - Cookie value is `${token}.${HMAC(SESSION_SECRET, token)}` — the
//     signature lets us reject tampered cookies before hitting the DB.
//   - Session lookup: cookie → verifyAndExtractToken → hashToken → DB query
//     for sessions.token_hash.
//
// Why both signature AND hashed-token lookup? The signature is a fast-path
// reject for cookie tampering (no DB roundtrip). The hashed lookup is the
// real auth check. Either alone would work; both together give "fail fast
// + zero-secret-leak if the DB ever leaks."

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { env } from './env';

export const COOKIE_NAME = 'exsol_session';
// __Host- prefix would be stronger (browser enforces Secure + Path=/ + no
// Domain) but it also refuses non-HTTPS, breaking `next dev` on localhost.
// Promote to '__Host-exsol_session' once we're prod-only.

// 7 days. Per O3 in handoff, role-specific durations are pending confirmation;
// 7d is the SaaS default that doesn't force re-login mid-day.
export const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

// ─── Token primitives ──────────────────────────────────────────

/** New opaque session token (256 bits, base64url-encoded ≈ 43 chars). */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA256(token) → hex. Stored in sessions.token_hash, never the raw token. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// ─── Cookie signing ────────────────────────────────────────────

function requireSecret(): string {
  if (!env.SESSION_SECRET) {
    throw new Error(
      'SESSION_SECRET is required for session cookies. ' +
        'Generate with `openssl rand -base64 48` and set in .env.',
    );
  }
  return env.SESSION_SECRET;
}

function sign(token: string, secret: string): string {
  return createHmac('sha256', secret).update(token).digest('base64url');
}

/** Returns `${token}.${sig}` for the cookie value. */
export function signedCookieValue(token: string): string {
  return `${token}.${sign(token, requireSecret())}`;
}

/**
 * Returns the raw token if the cookie's signature verifies; otherwise null.
 * Constant-time signature comparison defends against timing oracles.
 */
export function verifyAndExtractToken(cookieValue: string): string | null {
  const secret = env.SESSION_SECRET;
  if (!secret) return null;
  const dot = cookieValue.indexOf('.');
  if (dot < 1 || dot === cookieValue.length - 1) return null;
  const token = cookieValue.slice(0, dot);
  const sig = cookieValue.slice(dot + 1);
  const expected = sign(token, secret);
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(sigBuf, expectedBuf)) return null;
  return token;
}

// ─── Next.js cookie I/O ────────────────────────────────────────

export interface SessionCookieOptions {
  token: string;
  expiresAt: Date;
}

export async function setSessionCookie({ token, expiresAt }: SessionCookieOptions): Promise<void> {
  const store = await cookies();
  store.set({
    name: COOKIE_NAME,
    value: signedCookieValue(token),
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export async function readSessionCookie(): Promise<string | null> {
  const store = await cookies();
  const c = store.get(COOKIE_NAME);
  if (!c) return null;
  return verifyAndExtractToken(c.value);
}
