import pino, { type Logger as PinoLogger } from 'pino';
import { env } from './env';

// Per-request loggers are created in src/lib/http.ts via
// logger.child({requestId}) so every log line emitted during a request
// can be correlated.
//
// IMPORTANT: no `transport` config. pino-pretty uses a worker thread
// that Next.js's bundler does not include, which crashes every request
// with `Cannot find module .../vendor-chunks/lib/worker.js`. In dev,
// pipe stdout through `pino-pretty` on the command line if you want
// colorized output, e.g. `pnpm dev | pino-pretty`. In prod, JSON is the
// correct shape for log aggregators anyway.
export const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
});

// Use this type when accepting an injected logger in service code, so the
// child loggers created in http.ts are assignable too.
export type Logger = PinoLogger;
