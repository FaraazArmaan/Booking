// IAMS module-specific errors. Each subclass extends one of the 9 platform
// bases in src/lib/errors.ts and overrides ONLY `code`. HTTP status mapping
// lives in the base class — change a status here once, every error of that
// shape follows.
//
// Wire `code` values are part of the public API contract. Clients branch on
// them. Do not rename without bumping /api/v1.

import {
  BadRequestError,
  ConflictError,
  UnauthenticatedError,
  ValidationError,
} from '@/lib/errors';

export class EmailAlreadyUsed extends ConflictError {
  override readonly code = 'EmailAlreadyUsed';
  constructor(email?: string) {
    super('An account with that email already exists.', email ? { email } : undefined);
  }
}

export class WeakPassword extends ValidationError {
  override readonly code = 'WeakPassword';
  constructor(reason: string) {
    super(reason, { field: 'password' });
  }
}

export class InvalidCredentials extends UnauthenticatedError {
  override readonly code = 'InvalidCredentials';
  constructor() {
    // Intentionally generic — see Module 2 §"Security rules — no enumeration".
    super('Invalid email or password.');
  }
}

export class SessionExpired extends UnauthenticatedError {
  override readonly code = 'SessionExpired';
  constructor() {
    super('Your session has expired. Please sign in again.');
  }
}

export class OAuthProviderError extends BadRequestError {
  override readonly code = 'OAuthProviderError';
  constructor(message = 'OAuth provider returned an error.', details?: Record<string, unknown>) {
    super(message, details);
  }
}

export class TenantRequired extends BadRequestError {
  override readonly code = 'TenantRequired';
  constructor() {
    super('This action requires an active tenant membership.');
  }
}
