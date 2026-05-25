// Platform-wide error catalog (Foundation §4).
//
// Rules:
//   - Throwing an AppError subclass is the ONLY way a service signals failure.
//     No nullable returns, no Result types.
//   - Routes never try/catch. withErrorHandling (src/lib/http.ts) wraps every
//     route and converts thrown errors into the standard envelope.
//   - Internal errors NEVER expose `message` or `details` to the client —
//     withErrorHandling rewrites them to a generic message + the requestId
//     for support correlation. The full error is logged server-side.
//
// Module-specific subclasses (e.g. EmailAlreadyUsed) live in their module's
// shared/errors.ts and extend one of the 9 bases here.

export type ErrorDetails = Record<string, unknown> | undefined;

export abstract class AppError extends Error {
  abstract readonly status: number;
  abstract readonly code: string;
  readonly details: ErrorDetails;

  constructor(message: string, details?: ErrorDetails) {
    super(message);
    this.name = this.constructor.name;
    this.details = details;
  }

  // Wire envelope shape (Foundation §3). Internal errors override this
  // to sanitize before serialization.
  toEnvelope(): { code: string; message: string; details: ErrorDetails } {
    return { code: this.code, message: this.message, details: this.details };
  }
}

// ─── 9 base subclasses ─────────────────────────────────────────

// NOTE on `code: string` (not a literal): each base class sets a default
// code, but module-specific subclasses (e.g. EmailAlreadyUsed extends
// ConflictError with code='EmailAlreadyUsed') need to override. TS only
// permits override when the parent's property type is wide enough — so
// these are `code: string`, not inferred-literal.

export class BadRequestError extends AppError {
  readonly status = 400;
  readonly code: string = 'BadRequest';
}

export class ValidationError extends AppError {
  readonly status = 400;
  readonly code: string = 'Validation';
}

export class UnauthenticatedError extends AppError {
  readonly status = 401;
  readonly code: string = 'Unauthenticated';
}

export class ForbiddenError extends AppError {
  readonly status = 403;
  readonly code: string = 'Forbidden';
}

export class NotFoundError extends AppError {
  readonly status = 404;
  readonly code: string = 'NotFound';
}

export class ConflictError extends AppError {
  readonly status = 409;
  readonly code: string = 'Conflict';
}

export class MethodNotAllowedError extends AppError {
  readonly status = 405;
  readonly code: string = 'MethodNotAllowed';
}

export class RateLimitedError extends AppError {
  readonly status = 429;
  readonly code: string = 'RateLimited';
}

export class InternalError extends AppError {
  readonly status = 500;
  readonly code: string = 'Internal';

  constructor(message = 'Internal error', details?: ErrorDetails) {
    super(message, details);
  }

  // Strip everything sensitive before serializing for the client.
  override toEnvelope() {
    return { code: this.code, message: 'Internal error', details: undefined };
  }
}

// Convenience: wrap an unknown caught value into an InternalError.
export function toInternal(err: unknown): InternalError {
  if (err instanceof InternalError) return err;
  const message = err instanceof Error ? err.message : String(err);
  return new InternalError(message, { cause: err });
}
