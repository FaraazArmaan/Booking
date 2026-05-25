import pino from 'pino';
import { env } from './env';

// Pretty in dev for readability; JSON in prod for log aggregators.
// requestId binding happens per-request in src/lib/http.ts (task #10).
export const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  transport:
    env.NODE_ENV === 'development'
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } }
      : undefined,
});

export type Logger = typeof logger;
