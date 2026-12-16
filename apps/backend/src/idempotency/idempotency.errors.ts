import { ApiError } from '../common/api-error';

export function idempotencyKeyReused() {
  return new ApiError(
    422,
    'IDEMPOTENCY_KEY_REUSED',
    'This Idempotency-Key was already used with a different request',
  );
}

export function invalidIdempotencyKey() {
  return new ApiError(400, 'INVALID_REQUEST', 'Idempotency-Key must be 1 to 255 characters');
}
