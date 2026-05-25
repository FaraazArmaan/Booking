// Applies all pending db/migrations/* against NEON_DEV_URL.
// Drizzle tracks applied migrations in a `__drizzle_migrations` table it
// creates on first run, so re-running is a no-op when up to date.
//
// Run: pnpm db:migrate

import { drizzle } from 'drizzle-orm/neon-http';
import { migrate } from 'drizzle-orm/neon-http/migrator';
import { neon } from '@neondatabase/serverless';
import { env } from '../src/lib/env';
import { logger } from '../src/lib/pino';

async function main() {
  const sql = neon(env.NEON_DEV_URL);
  const db = drizzle(sql);
  logger.info('applying drizzle migrations…');
  await migrate(db, { migrationsFolder: 'db/migrations' });
  logger.info('migrations up to date.');
}

main().catch((err) => {
  logger.error({ err }, 'migration failed');
  process.exit(1);
});
