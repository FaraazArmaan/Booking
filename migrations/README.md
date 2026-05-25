# Migrations

Schema migrations for the ExSol platform, applied to a Neon Postgres `dev` branch during local development.

## Apply order

Files run in numeric prefix order. Never edit a migration that has been applied to a shared branch — add a new file instead.

```
0001_tenants.sql
0002_users.sql
0003_auth_methods.sql
0004_sessions.sql
0005_persons.sql
```

## One-time setup

1. Create a Neon project at https://console.neon.tech.
2. Create a branch named `dev` off `main` (Neon UI → Branches).
3. Copy the `dev` branch connection string into `.env` at the repo root:

   ```
   NEON_DEV_URL=postgresql://...neon.tech/...?sslmode=require
   ```

   (`.env.example` shows the format. `.env` is git-ignored.)

## Apply

From the repo root, load `.env` and run all migrations in order:

```bash
set -a && source .env && set +a
for f in migrations/000*.sql; do
  echo ">>> $f"
  psql "$NEON_DEV_URL" -v ON_ERROR_STOP=1 -f "$f"
done
```

`ON_ERROR_STOP=1` aborts at the first SQL error instead of continuing past it.

## Verify

```bash
psql "$NEON_DEV_URL" -c '\dt'
```

Expect five tables: `auth_methods`, `persons`, `sessions`, `tenants`, `users`.

## Re-running

There is no migration history table yet (deferred until we cross ~15 files). Re-running these against a populated branch will fail because the tables already exist. To re-apply from scratch, reset the `dev` branch in the Neon UI (Branches → ⋯ → Reset from parent) — copy-on-write makes this near-instant.
