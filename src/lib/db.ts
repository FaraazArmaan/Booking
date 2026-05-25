import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import * as schema from '@db/schema';
import { env } from './env';

// Neon HTTP driver: one HTTP request per query (or per transaction batch).
// No persistent TCP connection → no pool exhaustion on serverless cold
// starts. Trade-off: interactive multi-step transactions aren't possible;
// use db.transaction(callback) which batches the callback's awaits into
// a single round-trip. See drizzle-orm/neon-http docs.
const sql = neon(env.NEON_DEV_URL);

export const db = drizzle(sql, { schema });
export type DB = typeof db;
// `tx` is the transaction-scoped client passed to db.transaction(fn).
// Re-exported here so call sites can type their helper signatures.
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
