import { z } from 'zod';

// Validated at module load — any import of `env` throws if required vars
// are missing. Boot-time failure beats runtime surprise.
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  NEON_DEV_URL: z.string().url().min(1),
  // SESSION_SECRET: required once we sign cookies in Pass 1 task #10.
  // Left optional now so bootstrap can boot without it.
  SESSION_SECRET: z.string().min(32).optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Stderr only — never the logger (logger depends on env).
  console.error('Invalid environment:', parsed.error.flatten().fieldErrors);
  throw new Error('Environment validation failed. See errors above.');
}

export const env = parsed.data;
export type Env = typeof env;
