# Foundation — ExSol Platform

**Locked:** 2026-05-25. Inherit before any code.

This document is the platform-wide source of truth for **how** ExSol is built — stack, layout, conventions, error contract, test discipline. `docs/handoff.md` covers **what** is being built (module specs, design decisions D1–D15, open questions). When the two conflict, `foundation.md` wins on *how*, `handoff.md` wins on *what*; if a conflict survives that rule, update both.

---

## 1. Stack

| Layer | Choice |
|---|---|
| Language | TypeScript (Node 20) |
| Runtime | Netlify Functions (Node, not Edge — `@node-rs/argon2` is native) |
| Web framework | Next.js 15 (App Router) |
| DB | Postgres on Neon (HTTP driver, `@neondatabase/serverless`) |
| ORM / query builder | Drizzle |
| Validation | Zod |
| Password hash | argon2id via `@node-rs/argon2` |
| OAuth handshakes | `arctic` |
| Sessions | Custom server-side `sessions` table + signed cookie |
| Logging | `pino` (structured, requestId-bound) |
| Email *(deferred)* | nodemailer + Gmail SMTP |
| Payments *(deferred, D11)* | Razorpay |
| Hosting | Netlify (app) + Neon (DB) |
| Local dev | Neon `dev` branch (shared with integration tests for now) |
| Secrets | Netlify env vars + local `.env` (gitignored). All env validated via Zod at boot. |

---

## 2. Folder layout

```
app/                         Next.js routes + UI (thin adapters only)
app/api/v1/...               API routes (parse → validate → call capability → return envelope)

src/modules/<name>/          A headless module
src/modules/<name>/index.ts  D14 facade — ONLY exports of this file are public
src/modules/<name>/{role}/   Role-bucketed services (admin/owner/manager/employee/customer)
src/modules/<name>/shared/   schema.ts, repository.ts, policies.ts, errors.ts, types.ts

src/lib/                     db.ts, session.ts, errors.ts, http.ts, env.ts,
                             test-factories.ts, pino.ts

db/schema.ts                 Aggregates each module's schema (re-exports)
db/migrations/               drizzle-kit output (committed)

tests/e2e/                   Cross-module tests
scripts/                     seed-admin, reset-dev, seed-demo
```

**Rules:**
- A module's internals (`shared/`, `{role}/`) are private. Other modules import only from `src/modules/<name>` (the facade). **D14.**
- Migrations are NOT role-bucketed; schema is tenant-scoped, not role-scoped. **D12.**
- `src/lib/` is platform-wide; if it grows module-specific helpers, move them inside the module.

---

## 3. API conventions

- **Prefix `/api/v1/` from day 1.** No unversioned routes.
- **Resource-first URLs; modules invisible.** `/api/v1/users` not `/api/v1/iams/users`.
- **Envelope (mutually exclusive: `data` XOR `error`):**

  Success:
  ```json
  { "data": { ... }, "meta": { "requestId": "req_abc", "...": "..." } }
  ```
  Error:
  ```json
  { "error": { "code": "EmailAlreadyUsed", "message": "...", "details": { ... } },
    "meta": { "requestId": "req_abc" } }
  ```
- **Field naming:** camelCase on the wire, snake_case in the DB. Repository layer translates.
- **Dates:** ISO 8601 UTC.
- **Pagination:** cursor-based always. No offset/limit.
- **Sessions:** delivered both ways — httpOnly + Secure + SameSite=Lax cookie *and* echoed in response body. Client may use either; cookie is the security primitive, body is for SPA convenience.
- **Status codes:** standard HTTP. **404 for both "missing" AND "cross-tenant denied"** — never 403 for cross-tenant (prevents existence leak). Repository enforces this; route adapters never see the difference.
- **`requestId`:** generated per request, logged in every line emitted during that request, and echoed in `meta.requestId`.

---

## 4. Error contract

**`AppError` base + 9 subclasses:**

| Subclass | HTTP |
|---|---|
| `BadRequest` | 400 |
| `Validation` | 400 |
| `Unauthenticated` | 401 |
| `Forbidden` | 403 |
| `NotFound` | 404 (also returned for cross-tenant denial) |
| `Conflict` | 409 |
| `RateLimited` | 429 |
| `MethodNotAllowed` | 405 |
| `Internal` | 500 |

**Module-specific subclasses** extend the above (re-export the HTTP status):
- `InvalidCredentials` (Unauthenticated)
- `EmailAlreadyUsed` (Conflict)
- `WeakPassword` (Validation)
- `SessionExpired` (Unauthenticated)
- `OAuthProviderError` (BadRequest)
- `TenantRequired` (BadRequest)

**Rules:**
- Routes use the central `withErrorHandling` middleware. **No `try/catch` in route files.**
- Internal errors (`AppError.Internal` or unhandled) NEVER expose details or stack to the client. They log full detail server-side with the requestId; client gets `{error: {code: "Internal", message: "Internal error", details: null}, meta: {requestId}}`.
- Throwing an `AppError` subclass is the *only* way a service signals failure. No nullable returns, no Result types.

---

## 5. Tests

- **Framework:** Vitest.
- **Three layers, three locations:**
  - Unit — co-located with code (`*.unit.test.ts`).
  - Integration — co-located with code (`*.int.test.ts`), runs against Neon (shared `dev` branch for now; switch to a `test` branch when team grows or test parallelism increases).
  - End-to-end — `tests/e2e/`.
- **Per-test transaction rollback** for integration tests. Each test opens a transaction, exercises the repository/service, then rolls back. State never persists.
- **Factories centralized** in `src/lib/test-factories.ts` and shared with seed scripts. One source of truth for "build a valid User"/"build a valid Tenant" etc.
- **No coverage % gate.** The must-pass test set per module defines "done." See §7 for Module 1's set.

---

## 6. Multi-tenancy (echo of D3 + D13)

- `User` has NO `tenant_id`. It's pure global identity.
- `TenantMembership(user_id, tenant_id, role)` is the join. One human → many memberships.
- `Session` carries `active_membership_id`. Cross-tenant queries auto-filter on `pinned membership.tenant_id`.
- **Repository signatures REQUIRE the tenant context.** Queries cannot forget to filter — the type system makes it impossible.
- **Cross-tenant requests return 404, not 403** (existence-leak prevention).

---

## 7. Module 1 build discipline (D15)

**Ship `signupAsOwner` end-to-end before any other capability is touched.** The 11 capabilities listed in `handoff.md` §Module 1 are *internal* building blocks; the facade exports only what's shipped.

**Build order (strict):**
1. Schema (`src/modules/iams/shared/schema.ts`)
2. Migrations (`drizzle-kit generate` → `db/migrations/0000_initial.sql`)
3. Repository (`src/modules/iams/shared/repository.ts`)
4. Service (`src/modules/iams/owner/signup-as-owner.ts`) — ONLY `signupAsOwner`
5. Route adapter (`app/api/v1/auth/signup/route.ts`)
6. Tests (the 6 must-pass set below)

**`signupAsOwner` contract:**
- **Input:** `{ email, password, name, businessName, businessType }` (Zod-validated; exact schema TBD when service is built)
- **Effect (one transaction):** insert User + Tenant + TenantMembership(role='owner') + AuthMethod(type='email', argon2id hash) + Session pinned to the new membership.
- **Output:** `{ data: { user, tenant, membership, session }, meta: { requestId } }` + session cookie set on the response.
- **Auth required to call:** none (anonymous endpoint).

**The 6 must-pass tests (define "done" for Module 1):**

| # | Test |
|---|---|
| a | Happy path — valid input produces 4 DB rows + 1 session, sets cookie, returns success envelope |
| b | Returns 409 `EmailAlreadyUsed` when email (case-insensitive) collides with an existing user |
| c | Returns 400 `WeakPassword` when password fails strength rules |
| d | Returns 400 `Validation` at the route boundary when payload is malformed; DB is never touched |
| e | Transaction atomicity — forced failure mid-transaction leaves **zero** rows in any of the 4 tables |
| f | Session integrity — cookie flags (httpOnly, Secure, SameSite=Lax, Path=/) correct AND the cookie token hashes to the same `sessions.id` returned in the body |

When all 6 pass, Module 1 is "done" for this slice. Then — and only then — `signin`, `me`, `switch`, etc.

---

## 8. Decision delta vs `handoff.md`

This Foundation introduces two new decisions that extend §2 of `handoff.md`:

- **D14 — Module facade.** `src/modules/<name>/index.ts` is the only public surface of a module. Cross-module imports MUST go through it. Why: lets a module's internals refactor without breaking consumers; makes "what's public" auditable in one file per module.
- **D15 — signupAsOwner-first.** Module 1 ships exactly one public capability (`signupAsOwner`) end-to-end before any other capability is implemented. Why: enforces vertical-slice discipline; "done" is provable per slice, not deferred to "when everything is built."

The handoff's decisions table should be updated to add D14/D15 with these justifications.

---

## 9. Operating rule

**When in doubt, the architect (user) owns design decisions. Ask before defaulting.**

If a future request seems to violate any rule above (e.g., "just add a `try/catch` in the route", "skip `/api/v1/` for this one"), surface the conflict explicitly rather than complying silently.
