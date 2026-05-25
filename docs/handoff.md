# Handoff — ExSol Platform: Module Implementation

**Next session:** Implement E (ExSol) modules step-by-step in claude-code, one at a time, user-guided. Build order: **User DB → Login → Calendar → Payment.**

**User context:** Operator/architect (not a developer). Previously ran a small marketing agency. New role at ExSol is to *think in systems and design modules*, not to be a coding grunt. Will direct claude-code rather than be directed by it. All design decisions are owned by the user; claude-code executes.

---

## 1. The platform (one-paragraph context)

E (ExSol) is a multi-tenant platform that **collects each client business's product/service data once** and reuses that data to (a) push products across online channels (WhatsApp, Meta, Amazon), (b) run the business via an ERP, and (c) generate the client's customer-facing sites (Ecommerce / Catalog / Portfolio / Booking). The architectural spine is *"collect once, reuse everywhere."*

**System view (6 systems):**
1. IAMS — identity & access (split internally into Login + User DB submodules)
2. Data Collection App — onboarding capture
3. The Spine — canonical data store + API
4. ERP — operations (13 modules live inside as sub-level)
5. Channel Publishing — pushes Listings to WhatsApp / Meta / Amazon
6. Site Generator — emits the 4 site types

**Architectural stance:** Modules are headless / API-first (the "camera + interchangeable bodies" pattern). The Booking engine knows nothing about doctors, hospitals, salons — only generic `Resource`, `Customer`, `Booking`.

---

## 2. Strategic decisions made (locked in)

| # | Decision | Why |
|---|---|---|
| D1 | **Listings, not Products.** Listings are typed: `sellable` / `bookable` / `display-only`. Universal fields (name, photos, description, category, `client_id`) + type-specific fields. | A portfolio piece is not a product. Flat "Product" model breaks for Portfolio + Booking sites. |
| D2 | **One `User` table for identity; role lives on `TenantMembership`** (not on User). Roles: `admin`, `owner`, `manager`, `employee`, `customer`. | Same human can hold different roles at different tenants (Owner of Shop A, Manager at Shop B). Role is a property of the *relationship*, not of the person. |
| D3 | **Hard tenant isolation (Option A) + TenantMembership for users.** Tenant-scoped rows (Booking, Resource, AvailabilityRule, AuthMethod usage) carry `tenant_id` and auto-filter. Users are NOT tenant-scoped directly: a `User` is a human; a `TenantMembership(user_id, tenant_id, role)` is the join. One human can have many memberships (an Owner who runs two shops; a Manager who works at two). The active session pins exactly one TenantMembership; all tenant-scoped queries auto-filter on that membership's `tenant_id`. | Pure flat `User.tenant_id` breaks the moment one human relates to more than one shop, which the boss has stated is a near-term reality. Junction table accommodates it without schema surgery later. |
| D4 | **Booking flow: slot-first, then sign-in, then optional payment.** | Conversion UX; industry standard (Calendly, OpenTable). |
| D5 | **No "ghost user."** Booking has nullable `user_id` until sign-in attaches it. | Simpler than creating fake users; one nullable FK. |
| D6 | **Slot locking via DB constraint:** `UNIQUE (resource_id, starts_at)` on confirmed bookings. | DB-level prevents race conditions under concurrency. |
| D7 | **Sessions server-side & revocable** (token hashed in DB). Not stateless JWTs. | Allows immediate logout / forced revocation. |
| D8 | **Passwords: argon2id.** Never plaintext. | Modern standard. |
| D9 | **Google OAuth via a maintained library** — do not hand-roll OAuth. | OAuth is full of subtle vulnerabilities. |
| D10 | **Headless modules.** Each module exposes API + thin SDK; the ERP web app provides today's UI. | Lets future hosts (mobile, WhatsApp bot, embedded widgets) reuse the same engines. |
| D11 | **Payment provider: Razorpay** (when implemented). Toggled per-tenant in Owner settings. | User is in India; Razorpay is the local standard. |
| D12 | **Role-bucketed folder structure across every module.** Inside each module: `{module}/customer/`, `{module}/admin/`, `{module}/owner/`, `{module}/employee/`, `{module}/manager/` (where applicable), plus `{module}/shared/` for cross-role helpers. Migrations are NOT role-bucketed (schema is tenant-scoped, not role-scoped). | Lets modules be combined or hosted side-by-side without naming collisions or layout drift; reading any module feels structurally identical. Added 2026-05-25. |
| D13 | **Session pins one TenantMembership.** A Session row carries both `user_id` and `active_membership_id`. The repository's tenant-scope guard reads `active_membership_id`. A shop-switcher UI lets multi-shop users (Owners with two shops, cross-shop Managers) re-pin without re-authenticating. | Without this, multi-shop users can't be tenant-scoped at all. Pinning per-session is the standard pattern (Slack workspace switcher, GitHub org switcher). |
| D14 | **Module facade.** `src/modules/<name>/index.ts` is the ONLY public surface of a module. Cross-module imports must go through it; never reach into a sibling module's `shared/` or role buckets. | Lets a module's internals refactor freely without breaking consumers; what's public is auditable in one file per module. Added 2026-05-25 with Foundation lock-in. |
| D15 | **signupAsOwner-first.** Module 1 ships exactly ONE public capability (`signupAsOwner`) end-to-end — through 6 must-pass tests — before any other capability (signin, me, switch, addMembership, ...) is implemented. The 11 capabilities in the Module 1 spec are internal building blocks; the facade exports only what's shipped. | Enforces vertical-slice discipline. "Done" is provable per slice rather than deferred to a giant "when everything is built." Added 2026-05-25 with Foundation lock-in. |
| D16 | **Pass-based delivery.** Login system ships in 5 strictly sequential passes (1 signup → 2 signin/sessions → 3 admin read → 4 account-mgmt write → 5 same UI for non-admin roles). Pass N requires Pass N-1's must-pass tests green AND a manual end-to-end demo AND user review before starting. Do NOT silently begin Pass N+1. | Tracer-bullet vertical slices: every pass produces a complete, demoable user-visible flow. Forces the system to be browser-usable at every checkpoint, not just at the end. Added 2026-05-25. |
| D17 | **UI components role-bucketed + `canPerform` rendering.** `app/_components/{admin,owner,manager,employee,customer,shared}/` mirrors backend D12. Pages import `canPerform(me, action)` from `src/modules/iams/shared/policies` to gate rendering; **HIDE entirely** when role-gated (no greyed-out role-restricted UI — leaks feature existence), GREY-OUT only for situational blocks. `canPerform` is the single source of truth: same function used by UI and service; UI gating is decoration, the service is authoritative. | Two-source authorization always drifts. One function, two consumers, no drift. Mirrors backend bucketing so the codebase reads structurally identical front-to-back. Added 2026-05-25. |

**UI invariants (parallel L-series, locked 2026-05-25):**

| # | Invariant | Why |
|---|---|---|
| L1 | **ONE signin page for ALL roles.** Server-side routing after successful signin decides destination based on memberships (admin → admin dash, 1 membership → that role's dash, 2+ → choose-shop). Never per-role signin URLs. | Per-role URLs leak role membership by probing — an unauthenticated attacker learns role just by testing which URL accepts an email. Same logic as 404-not-403 for cross-tenant. |
| L2 | **Passwords / credentials NEVER displayed in plaintext** in UI or API, ever. Account Management shows status badges (`🔑 Password set`, `🔵 Google Linked`) + reset/unlink actions, never the value. | Argon2id is one-way by design; even admin cannot retrieve a password. If the UI could show one, the API would have to expose it — that means the value lives in memory somewhere it shouldn't. |
| L3 | **ONE Account Management React component** for all five role views. The repository returns differently-scoped rows based on session role; the UI renders the same list regardless. | Five separate pages would duplicate render logic AND duplicate authorization checks in the UI layer. One component + repository-layer scoping = authorization lives in one place; UI stays dumb. |

> **See also:** [`docs/foundation.md`](./foundation.md) for platform-wide implementation conventions (stack, folder layout, API envelope, error catalog, test discipline, UI invariants §10, Pass plan §11, role-gated rendering §13, Pass-1 acceptance criteria §14). `foundation.md` is the source of truth for **how**; this document remains the source of truth for **what**.

---

## 3. Module specs (in build order)

### Module 1 — User Database (build first; everything else depends on it)

**Purpose:** The identity store. Holds Tenants, Users, AuthMethods, and the relationships between them.

**Entities:**

```
Tenant {
  id, name, business_type ('store'|'doctor'|'restaurant'|...),
  settings_json (e.g., {"payments_enabled": false}),
  created_at
}

User {                       -- a human; no tenant_id, no role here
  id, email (unique globally), phone, name,
  created_at
}

TenantMembership {           -- the join. One human can have many.
  id, user_id (FK User), tenant_id (FK Tenant),
  role ('admin'|'owner'|'manager'|'employee'|'customer'),
  joined_at,
  UNIQUE (user_id, tenant_id)
}
-- Note: admin membership rows use a special sentinel tenant, OR tenant_id is
-- nullable for admins only — the migration decides. Recommended: nullable
-- tenant_id for admin-only rows; CHECK enforces it's null iff role='admin'.

AuthMethod {
  id, user_id (FK User),
  type ('email'|'google'|'phone'),
  provider_uid (e.g., google sub claim),
  secret_hash (argon2id; null for OAuth methods),
  created_at
}

Session {
  id, user_id, active_membership_id (FK TenantMembership; nullable for admin sessions),
  token_hash, expires_at,
  ip, user_agent, created_at
}

-- Placeholder for future O1 resolution (Hybrid model):
Person {  -- ship as empty/unused for now; costs nothing
  id, email, phone, name, created_at
}
-- If O1 lands on Hybrid later: User.person_id FK Person added.
```

**Critical invariant (write into every query layer):**
> *Every read/write on tenant-scoped tables (Booking, Resource, AvailabilityRule, AuthMethod, TenantMembership) MUST filter by the active session's `tenant_id` (= the pinned TenantMembership's `tenant_id`). User is NOT tenant-scoped — a User row is global identity; the per-tenant role/permissions live in TenantMembership. Implement tenant-scoping as a repository-layer guard so individual queries cannot forget; the repository's signatures require the tenant.*

**Capabilities (API):**
```
createTenant(name, business_type) → Tenant
findUserByEmail(email) → User?                     -- global lookup (email is globally unique)
verifyPassword(user, plaintext) → bool
createUser(email, hash, name, phone?) → User       -- pure identity; no role/tenant
linkAuthMethod(user, provider, provider_uid) → ok
addMembership(user_id, tenant_id, role) → TenantMembership
revokeMembership(user_id, tenant_id) → ok
listMemberships(user_id) → [TenantMembership]      -- for the shop-switcher UI
getUserById(id) → User
updateProfile(user, fields) → ok
listMembersOfTenant(tenant_id, filters) → [User + role]
```

**Scope today:** Schema + the capabilities above + admin seed script.
**Deferred:** Person/Hybrid wiring, audit log, impersonation, soft-delete.

**Status (2026-05-25, Pass 1 mid-flight — signup vertical slice operational):**

Schema absorption is **complete** and **migrated to Drizzle**. Foundation locked (`docs/foundation.md`) plus 5-pass plan (D16) and UI/role-gating decisions (D17, L1-L3). Pass 1 (signupAsOwner) is **8 of 10 tasks done**; remaining work is `seed-admin` + the formal Vitest test suite + the architect-driven Pass-1 review.

| Task | Status | Commit |
|---|---|---|
| #6  Persist Foundation to docs/foundation.md | ✓ | `b5935c7` + `73eb073` |
| #7  Bootstrap Next.js 15 + Drizzle skeleton | ✓ | `b44a204` |
| #8  Drizzle schema mirroring current Neon tables | ✓ | `263ac71` |
| #9  drizzle-kit migration + parity check + Neon cutover | ✓ | `9231111` |
| #10 src/lib/ scaffolding (db, errors, http, session, factories) | ✓ | `0dd4dbe` |
| #11 IAMS facade + signupAsOwner service + policies | ✓ | `24125a0` |
| #12 signup route adapter (`app/api/v1/auth/signup`) | ✓ | `252d84c` |
| #14 signup form UI + placeholder owner dashboard + driver fix | ✓ | pending |
| #15 seed-admin script | ⊠ next | — |
| #13 port 25 invariants + 6 must-pass signup tests to Vitest | ⊠ blocked on #15 | — |
| #16 manual e2e demo + acceptance review (Pass-1 gate) | ⊠ blocked on #13 | — |

**Decisions resolved during #11 (2026-05-25):**
- Password rules: length-only, min 8 / max 128. Centralized in `src/modules/iams/shared/policies.ts` (`assertPasswordStrength`).
- Session echo in response body: metadata only (`{session: {id, expiresAt}}`). Raw token lives ONLY in the httpOnly cookie. Narrowed Foundation §3 wording inline.
- `businessType`: closed Zod enum `store|doctor|restaurant|salon|other` (constant `BUSINESS_TYPES` in `src/modules/iams/shared/types.ts`). DB column stays open `text` — adding a value is a constant edit, no migration.
- Platform `src/lib/errors.ts` base classes widened `code` from inferred-literal to `code: string` so module-specific subclasses (`EmailAlreadyUsed extends ConflictError`, etc.) can override.

**Decisions / bugs resolved during #12+#14 (2026-05-25 — flagged here so the next session doesn't re-trip):**
- **Success status code:** 200 (not 201). Defer 201 + Location until `/api/v1/users/:id` exists.
- **Client IP source:** `x-forwarded-for` first hop, Netlify-edge pattern. Helper `getClientIp` lives in the route file; promote to `src/lib/` on the second consumer.
- **Form submission mechanism:** client-side `fetch` to `/api/v1/auth/signup`, not a Server Action. Honors D10 (headless modules — UI is just one consumer; mobile/WhatsApp/etc. hit the same endpoint).
- **Placeholder owner dashboard:** reads the session via `getSession` so the manual demo visually proves the full cookie → DB → render chain. Pass 2 will replace it.
- **🐛 #10 bug — pino transport crashed every API request.** `src/lib/pino.ts` used `transport: pino-pretty` in dev, which spawns a worker thread Next.js's bundler does NOT include → `Cannot find module .../vendor-chunks/lib/worker.js` → 500s. **Fixed:** dropped the transport; pino writes JSON to stdout. In dev pipe through `pnpm dev | pino-pretty` if you want colors.
- **🐛 #10 bug — `db.transaction(cb)` is NOT supported on Drizzle's neon-http driver.** Calling it throws `"No transactions support in neon-http driver"`. The previous comment in `src/lib/db.ts` claiming it batches into one round-trip was wrong. **Fixed:** repository now uses `db.batch([q1, q2, q3, q4, q5])`. Same atomicity (Neon's `sql.transaction([...])` → real BEGIN/COMMIT), but queries are an array, not a callback. Pre-computed UUIDs (already in plan) made this a one-shape-shift refactor. `src/lib/db.ts` comment now documents the limitation and points at neon-serverless (WebSocket) as the escape hatch if we ever need callback transactions.
- **IAMS facade gained `getSession`** — read the request cookie, verify signature, hash, JOIN sessions+users+memberships+tenants, return live row or null. Reused by the placeholder dashboard now, by Pass 2's `me()` later.

**Current repo state (verified at 2026-05-25 end-of-day):**
- `pnpm typecheck` / `pnpm lint` / `pnpm exec drizzle-kit check` all clean (1 pre-existing eslint warning in `.remember/tmp/last-ndc.ts` — not in source tree, ignore).
- Neon `dev` branch holds the 6 IAMS tables + `drizzle.__drizzle_migrations`. Smoke-test rows from today's run are in there (search `users.email LIKE 'smoke-%'` if you want to clean up).
- 25/25 invariants still pass (`psql "$NEON_DEV_URL" -f migrations/tests/invariants.sql | grep -c 'PASS:'`).
- `.env` has both `NEON_DEV_URL` and `SESSION_SECRET`.
- **End-to-end signup verified** via curl against the dev server:
  - Happy path → HTTP 200, `Set-Cookie: exsol_session=…; HttpOnly; SameSite=lax`, envelope `{data: {user, tenant, membership, session: {id, expiresAt}}, meta: {requestId}}` (NO `rawToken` in body — L2 holds).
  - Duplicate email → HTTP 409, `{error: {code: "EmailAlreadyUsed", message, details: {email}}}`.
  - Short password → HTTP 400, `{error: {code: "Validation", details: {issues: [Zod issue with path:['password']]}}}`.

**Files added today (Pass 1 work):**
- `src/modules/iams/shared/{errors,types,policies,repository,get-session}.ts`
- `src/modules/iams/owner/signup-as-owner.ts`
- `src/modules/iams/index.ts` (D14 facade — exports `signupAsOwner`, `signupAsOwnerSchema`, `getSession`, `BUSINESS_TYPES` + types)
- `app/api/v1/auth/signup/route.ts`
- `app/(auth)/signup/page.tsx` (client form)
- `app/(owner)/dashboard/page.tsx` (placeholder server-rendered dashboard)

**Files still missing for Pass-1 closure:**
- `scripts/seed-admin.ts` (#15)
- `tests/e2e/signup.test.ts` + co-located unit tests (#13 — 6 must-pass scenarios from Foundation §7)

**Next-session resume sequence — execute strictly in order:**
1. **Re-orient:** `git log --oneline -10`; re-read `docs/foundation.md` (§3 session-echo wording was narrowed today); skim the "Decisions / bugs resolved" bullets above so you don't re-trip the pino-transport or db.transaction landmines.
2. **Sanity check:**
   ```bash
   cd ~/Code/exsol
   pnpm typecheck && pnpm lint && pnpm exec drizzle-kit check
   set -a && . ./.env && set +a
   psql "$NEON_DEV_URL" -f migrations/tests/invariants.sql 2>&1 | grep -c 'PASS:'   # expect 25
   ```
3. **Task #15 — seed-admin script.** `scripts/seed-admin.ts` invoked via `pnpm seed:admin`. Uses `makeAdmin` from `src/lib/test-factories.ts` (already wired). Idempotent (check `findUserByEmailLower` first; no-op if the admin exists). Requires env: `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD`. Logs the inserted user + membership ids.
4. **Task #13 — port 25 invariants + 6 must-pass signup tests to Vitest.** Foundation §7 has the must-pass list verbatim. Use per-test transaction rollback (Foundation §5). The 25 SQL invariants in `migrations/tests/invariants.sql` should each become a Vitest case in `src/modules/iams/shared/schema.int.test.ts`.
5. **Task #16 — manual end-to-end demo + Pass-1 review** (Foundation §14). Open browser → `/signup` → fill form → submit → land on `/dashboard` with the welcome message → confirm session cookie in devtools → inspect new rows in Neon dashboard. Then write your acceptance note before starting Pass 2.

---

### Module 2 — Login (IAMS)

**Purpose:** Authenticate any person against any tenant, issue a session, expose `me()`.

**Capabilities (API):**
```
POST /auth/signup           (email, password)              → User
POST /auth/signin           (email, password)              → Session | {user, memberships, pre_session_token}
POST /auth/signin/google    (oauth_code)                   → Session | {user, memberships, pre_session_token}
POST /auth/session/pin      (pre_session_token, membership_id) → Session   -- multi-tenant users complete sign-in
POST /auth/session/switch   (session, membership_id)       → Session       -- D13 shop-switcher
POST /auth/signout          (session)                      → ok
POST /auth/password/change  (old, new)                     → ok
GET  /auth/me               (session)                      → User + active_membership + permissions
GET  /auth/memberships      (session)                      → [TenantMembership]   -- powers the switcher UI
```

**Flow — email signin (revised post-D2/D3/D13 absorption):**
1. Client POST /signin {email, password}
2. Auth API: find User by email **globally** (email is globally unique on `users.email`; no tenant scoping at lookup time).
3. Verify password (argon2id) against the `email`-type AuthMethod for that user.
4. Load `listMemberships(user_id)`:
   - 0 memberships → reject ("account exists but is not enrolled at any tenant"; same generic message — see security rules below).
   - 1 membership → auto-pin it; create Session with `active_membership_id` set.
   - 2+ memberships → return `{user, memberships: [...]}` with HTTP 200 + a short-lived "pre-session" token; client renders a shop-switcher; second call POST /auth/session/pin {pre_session_token, membership_id} creates the real Session.
5. Admin users may have a single membership with `tenant_id IS NULL` and `role='admin'` — auto-pinned exactly like the 1-membership case; their Session row carries `active_membership_id` pointing at the admin membership row (its tenant_id is null, which the repo guard interprets as "tenant-scoping disabled").
6. Return `{session_token, user, active_membership}`.

**Shop-switcher endpoint (D13):** POST /auth/session/switch {membership_id} — re-pins the current session to another of the same user's memberships without re-authenticating; verifies the membership belongs to the session's user (composite FK on `sessions(active_membership_id, user_id)` enforces this at the DB layer as a backstop).

**Security rules — DO NOT VIOLATE:**
- **No user enumeration.** "Invalid email or password" — same message for both. Same response time (use constant-time compare). Never auto-route failed login to signup.
- **Forgot-password (when implemented):** *"If an account exists for that email, we sent a link."* Never confirm existence.
- **Constant-time password comparison.** Library handles this; don't compare strings manually.
- **Rate-limit** signin attempts per email + per IP.

**Scope today:**
- Email signup/signin
- Google signin
- Signout
- `me()` endpoint
- Change password
- Wired end-to-end for Admin + Owner roles

**Deferred:** Password reset email, invitations (employee/customer), phone OTP, 2FA, impersonation.

---

### Module 3 — Calendar / Booking

**Purpose:** Owner defines bookable resources + availability; customers pick free slots; system creates bookings.

**Entities:**

```
Resource {
  id, tenant_id, name, duration_minutes,
  created_at
}

AvailabilityRule {
  id, resource_id, weekday (0-6),
  start_time, end_time,   -- in tenant's timezone
  created_at
}

Booking {
  id, tenant_id, resource_id,
  user_id (NULLABLE until sign-in attaches it),
  starts_at, ends_at,     -- stored UTC
  status ('tentative'|'pending_payment'|'confirmed'|'cancelled'|'expired'),
  expires_at,             -- for tentative holds; ~10min TTL
  payment_id (FK PaymentIntent, nullable),
  created_at
}

-- DB constraint:
UNIQUE (resource_id, starts_at) WHERE status IN ('confirmed', 'paid')
```

**Booking state machine:**
```
            (slot picked, anonymous)
                   │
                   ▼
              ┌─────────────┐  TTL expires
              │  tentative  ├────────────► expired
              └──────┬──────┘
                     │ user signs in
       ┌─────────────┴──────────────┐
       │                            │
  payments OFF                  payments ON
       │                            │
       ▼                            ▼
  ┌───────────┐              ┌─────────────────┐
  │ confirmed │              │ pending_payment │
  └───────────┘              └────────┬────────┘
                                      │ webhook success
                                      ▼
                                 ┌───────────┐
                                 │ confirmed │
                                 └───────────┘
       │
       │ owner/customer cancels
       ▼
  ┌───────────┐
  │ cancelled │
  └───────────┘
```

**Two flows to build:**

**(A) Owner setup flow:**
1. Owner → Settings → Booking
2. Add Resource (name, duration)
3. Set AvailabilityRules (weekly schedule)
4. Toggle `tenant.settings.payments_enabled`

**(B) Customer book flow:**
1. Customer views calendar of free slots (compute = AvailabilityRule minus existing confirmed Bookings)
2. Click slot → create Booking with `status=tentative`, `expires_at=now+10min`, `user_id=NULL`
3. Prompt sign-in (slot is held)
4. After sign-in: set `user_id`. If payments off → `confirmed`. If on → `pending_payment` + Razorpay redirect.
5. Razorpay webhook → `confirmed` on success / `expired` on abandon.
6. Confirmation email sent (when entering `confirmed`).

**Timezone rules:**
- Store all `starts_at`/`ends_at` in **UTC**.
- Display in the tenant's timezone (store `Tenant.timezone`).
- `AvailabilityRule.start_time`/`end_time` are in the tenant's local timezone (interpret on read).

**Slot computation:** Pure function `freeSlots(resource_id, date_range) → [slot]`. Should be a single SQL query joining AvailabilityRule and Bookings.

**Background job:** TTL sweeper — every 1 min, set `status=expired` on tentative bookings past `expires_at`.

**Scope today:**
- Tables + constraint
- Owner can define one Resource + weekly hours
- Customer-facing calendar (free slots query working)
- Booking creates row with 10-min hold; sign-in attaches user
- Confirmation email on confirm (no `.ics` yet)
- Payment toggle visible in settings (inert)

**Deferred:** Razorpay wiring, `.ics` attachment, reminder emails, cancellation UI, multi-resource per tenant, buffers between slots, recurring bookings, timezone-aware customer display polish.

---

### Module 4 — Payment

**Purpose:** When `tenant.settings.payments_enabled = true`, gate the booking confirmation behind a successful Razorpay payment.

**Entities:**

```
PaymentIntent {
  id, tenant_id, booking_id,
  provider ('razorpay'),
  provider_payment_id,
  amount_minor, currency,
  status ('created'|'authorized'|'captured'|'failed'|'refunded'),
  created_at, updated_at
}
```

**Flow:**
1. Booking enters `pending_payment` → create PaymentIntent → return Razorpay order_id to frontend
2. Frontend → Razorpay checkout
3. On success: Razorpay → webhook → verify signature → set PaymentIntent status, transition Booking → `confirmed`
4. On failure/timeout: Booking → `expired` (frees the slot)

**Security:** Verify webhook signature with Razorpay's documented HMAC method. Never trust the client redirect alone — webhook is the source of truth.

**Scope today:** NOT IMPLEMENTED. Toggle exists in Settings; flag passes through to Booking module's state machine, which short-circuits to `confirmed` when off.

**Deferred:** Razorpay live integration, refunds, partial captures, multi-provider abstraction.

---

## 4. Cross-cutting concerns (apply to every module)

- **Multi-tenancy:** Every row except Tenant has `tenant_id`. Query layer auto-filters. Add a test that proves Tenant A cannot read Tenant B's data via any endpoint.
- **Migrations:** Each schema change is a versioned migration file; never edit a deployed migration.
- **Secrets:** All keys (Razorpay, Google OAuth, SMTP) in environment variables; never committed.
- **Logging:** Log every auth event (signin, signout, password change). Redact tokens & passwords.
- **Error responses:** Generic errors to clients; detailed errors to server logs only.
- **Folder structure (D12):** Each module's source tree is bucketed by role — `{module}/customer/`, `{module}/admin/`, `{module}/owner/`, `{module}/employee/` (+ `manager/` where applicable), plus `{module}/shared/` for cross-role code. Migrations are exempt (schema is global per tenant, not per role).

---

## 5. Open questions — confirm with boss BEFORE coding (or in parallel)

| # | Question | Why it matters now |
|---|---|---|
| O1 | **Customer model:** Are E's end-customers "customers of Shop X" (siloed) or "E users who book at any business" (network)? Choosing Hybrid changes the schema. | Decides whether `Person` table is just a placeholder or load-bearing. |
| O2 | Does an Admin need to **impersonate** an Owner for support? | Touches session model + audit. |
| O3 | **Session lengths:** propose Customer 30d, Owner/Employee 12h, Admin 4h. Confirm? | Set defaults now or refactor later. |
| O4 | **Booking confirmation email:** customer only, or also the Owner? | Email templating decision. |
| O5 | Preferred transactional email provider (Resend / Postmark / SES)? | Pick one and configure once. |

If the boss doesn't answer before coding starts, code with the **recommendations** above and flag them as "assumed pending O1–O5 confirmation."

---

## 6. Whiteboards (reference — owned by user)

User has two physical whiteboards (Goodnotes):
- **E-wide whiteboard** (strategic, evolves over the week): Data Collection App → ERP (13 modules) → 4 site products.
- **Per-module whiteboard** for Login + Calendar (with explicit Decisions / Open-Questions / Scope-Today columns being added).

These whiteboards are the source of truth for design. Implementation must match them; if implementation reveals a gap, update the whiteboard *first*, then code.

---

## 7. Operating rhythm

The user works as architect, not coder. The rhythm for every module:

1. **Whiteboard the module** (purpose, personas, entities, capabilities, flows, decisions, open questions, scope today/deferred).
2. **Email boss** with whiteboard + smart questions.
3. **Then open claude-code** and direct the implementation, decision by decision.
4. **End-of-day report:** what shipped, what was deferred (with reasons), what's blocked on boss.

claude-code's job: execute decisions the user has already made on the whiteboard. claude-code's job is NOT to make architectural calls — if it wants to, the user must whiteboard it first.

---

## 8. Suggested skills for the next session

- **`superpowers:test-driven-development`** — every module gets characterization tests; especially important for multi-tenancy isolation (write the test that proves Tenant A can't read Tenant B before the feature is "done").
- **`superpowers:writing-plans`** — before each module, produce a written plan from the whiteboard.
- **`superpowers:verification-before-completion`** — verify each module end-to-end (signup → signin → tenant isolation → book a slot → confirmation email) before declaring "done." Evidence before assertion.
- **`grill-me`** (this skill) — pull this skill back in whenever a new design decision surfaces that wasn't on the whiteboard.
- **`supabase:supabase-postgres-best-practices`** — if using Postgres/Supabase, apply the schema patterns (RLS for tenant isolation could be considered as an additional safety net beyond app-layer filtering).

---

## 9. First-step prompt to use in fresh claude-code session

```
Read /tmp/handoff-exsol-modules.md. We are building the User Database
module first (Module 1 in the handoff). I am the architect; you implement
under my direction. Before any code, propose the exact migration file(s)
you intend to create — schema only, no app code yet. Show me the SQL.
I will approve or correct. Then we proceed table by table.
```

This forces claude-code to start with schema (not app code) and to wait for explicit approval — preserving the "architect directs grunt" relationship.

---

*Generated from the design conversation. The user owns every decision in this document. If anything here doesn't match the whiteboard, the whiteboard wins — update this doc.*
