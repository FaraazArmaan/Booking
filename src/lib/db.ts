import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import * as schema from '@db/schema';
import { env } from './env';

// Neon HTTP driver: one HTTP request per query. No persistent TCP, no
// pool exhaustion on serverless cold starts.
//
// IMPORTANT: `db.transaction(cb)` is NOT supported on this driver —
// calling it throws "No transactions support in neon-http driver". For
// atomic multi-statement work, use `db.batch([q1, q2, ...])`. db.batch
// queues an array of prebuilt queries and runs them as a single server-
// side transaction (Neon's `sql.transaction([...])` under the hood, with
// real BEGIN/COMMIT). The queries cannot reference each other's
// RETURNING values — pre-compute everything (UUIDs, hashes) up front.
//
// If we ever need callback-style transactions, switch to drizzle's
// neon-serverless (WebSocket) driver. That trades a bit of cold-start
// latency for full `db.transaction(cb)`.
const sql = neon(env.NEON_DEV_URL);

export const db = drizzle(sql, { schema });
export type DB = typeof db;
