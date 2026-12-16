import { ApiError } from '../common/api-error';

export function rateLimited(retryAfterSeconds: number) {
  return new ApiError(
    429,
    'RATE_LIMITED',
    `Too many hold requests. Try again in ${retryAfterSeconds} seconds`,
    undefined,
    { 'Retry-After': String(retryAfterSeconds) },
  );
}

// A21: fail closed when Redis can't be reached.
export function rateLimiterUnavailable() {
  return new ApiError(503, 'SERVICE_UNAVAILABLE', 'Hold requests are unavailable, try again later');
}
