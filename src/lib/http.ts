import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { AppError, ValidationError, toInternal } from './errors';
import { logger, type Logger } from './pino';

// Per-request context passed to handlers wrapped in withErrorHandling.
export interface RequestCtx {
  requestId: string;
  logger: Logger;
}

// Service handlers return any JSON-serializable value; we wrap it in the
// success envelope. Returning a NextResponse directly bypasses wrapping
// (used for redirects, etc.).
export type AsyncHandler = (
  req: Request,
  ctx: RequestCtx,
) => Promise<unknown | NextResponse>;

export interface Envelope<T = unknown> {
  data?: T;
  error?: { code: string; message: string; details?: unknown };
  meta: { requestId: string };
}

// ─── Public helpers ────────────────────────────────────────────

export function success<T>(data: T, requestId: string, init?: ResponseInit): NextResponse {
  const body: Envelope<T> = { data, meta: { requestId } };
  return NextResponse.json(body, init);
}

export function errorResponse(err: AppError, requestId: string): NextResponse {
  const body: Envelope = { error: err.toEnvelope(), meta: { requestId } };
  return NextResponse.json(body, { status: err.status });
}

// ─── The route wrapper ─────────────────────────────────────────
//
// Usage in app/api/v1/<...>/route.ts:
//   export const POST = withErrorHandling(async (req, ctx) => {
//     const body = await req.json();
//     return await iams.signupAsOwner(body, ctx);   // returns whatever
//   });
//
// On success: response body = { data: <returned value>, meta: { requestId } }
// On AppError throw: status = err.status, body = { error: ..., meta }
// On Zod throw: converted to ValidationError → 400
// On unknown throw: logged with detail; client sees Internal (no details)
export function withErrorHandling(handler: AsyncHandler) {
  return async (req: Request): Promise<NextResponse> => {
    const requestId = crypto.randomUUID();
    const reqLogger = logger.child({
      requestId,
      method: req.method,
      url: new URL(req.url).pathname,
    });
    reqLogger.debug('request received');
    try {
      const result = await handler(req, { requestId, logger: reqLogger });
      if (result instanceof NextResponse) return result;
      return success(result, requestId);
    } catch (err) {
      if (err instanceof AppError) {
        reqLogger.warn({ err: { code: err.code, message: err.message } }, 'app error');
        return errorResponse(err, requestId);
      }
      if (err instanceof ZodError) {
        const ve = new ValidationError('Request validation failed', {
          issues: err.issues,
        });
        reqLogger.warn({ err: ve.toEnvelope() }, 'validation error');
        return errorResponse(ve, requestId);
      }
      // Unknown error: log everything server-side, expose nothing.
      const internal = toInternal(err);
      reqLogger.error({ err }, 'unhandled error');
      return errorResponse(internal, requestId);
    }
  };
}
