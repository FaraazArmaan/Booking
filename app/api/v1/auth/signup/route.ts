// POST /api/v1/auth/signup
//
// Anonymous endpoint. Creates Tenant + Owner User + email AuthMethod +
// Session in one DB transaction. Sets the session cookie. Returns the
// public bundle MINUS the raw token (L2 — never let JSON see the secret).
//
// Why so thin: withErrorHandling (src/lib/http.ts) handles envelope
// shape, requestId, logging, Zod→400, AppError→status, unknown→500.
// The only logic the route owns is "shape the input → call the service
// → set the cookie → return the body the client should see."
//
// NO try/catch in this file (Foundation §4). If you find yourself
// wanting one, the service or repository is the right place — surface
// the failure as an AppError subclass instead.

import { withErrorHandling } from '@/lib/http';
import { setSessionCookie } from '@/lib/session';
import { signupAsOwner } from '@/modules/iams';

// Imports cross the module boundary through the D14 facade
// (src/modules/iams/index.ts). Never reach into shared/ or owner/ from
// outside the module.

export const POST = withErrorHandling(async (req) => {
  const body = await req.json();
  const ctx = {
    ip: getClientIp(req),
    userAgent: req.headers.get('user-agent') ?? null,
  };

  const result = await signupAsOwner(body, ctx);

  // Set the httpOnly cookie BEFORE returning. The raw token must
  // never reach the JSON serializer — destructure it out below.
  await setSessionCookie({
    token: result.rawToken,
    expiresAt: result.session.expiresAt,
  });

  const { rawToken: _omit, ...publicResult } = result;
  void _omit; // explicit: rawToken is intentionally discarded from the body
  return publicResult;
});

// ─── getClientIp ──────────────────────────────────────────────────
// Netlify Functions sit behind a proxy that sets `x-forwarded-for`. The
// first comma-separated entry is the real client IP; subsequent entries
// are proxy hops (which an attacker can spoof by setting their own header,
// but Netlify overwrites — only the leftmost entry from the edge is trusted).
//
// If the column isn't a valid inet, Postgres will reject the insert and
// the user gets a 500. We coerce obvious garbage to null. Promote to
// src/lib/ when a second route needs this.
function getClientIp(req: Request): string | null {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first && isPlausibleIp(first)) return first;
  }
  const xri = req.headers.get('x-real-ip');
  if (xri && isPlausibleIp(xri.trim())) return xri.trim();
  return null;
}

function isPlausibleIp(s: string): boolean {
  // Cheap shape check (Postgres inet validation is the real authority).
  // IPv4 dotted-quad OR contains a colon (IPv6) and only inet-legal chars.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return true;
  if (s.includes(':') && /^[0-9a-fA-F:.]+$/.test(s)) return true;
  return false;
}
