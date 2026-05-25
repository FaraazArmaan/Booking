import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

const url = process.env.NEON_DEV_URL;
if (!url) {
  throw new Error('NEON_DEV_URL is required for drizzle-kit. Set it in .env.');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './db/schema.ts',
  out: './db/migrations',
  dbCredentials: { url },
  // Drizzle defaults to non-strict; we want explicit confirmation on destructive ops.
  strict: true,
  verbose: true,
});
