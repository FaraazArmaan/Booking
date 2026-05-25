import pino, { type Logger as PinoLogger } from 'pino';
import { env } from './env';

// Pretty in dev for readability; JSON in prod for log aggregators.
// Per-request loggers are created in src/lib/http.ts via logger.child({requestId})
// so every log line emitted during a request can be correlated.
export const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  transport:
    env.NODE_ENV === 'development'
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } }
      : undefined,
});

// Use this type when accepting an injected logger in service code, so the
// child loggers created in http.ts are assignable too.
export type Logger = PinoLogger;
