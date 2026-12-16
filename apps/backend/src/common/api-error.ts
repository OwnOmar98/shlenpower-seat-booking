import { HttpException } from '@nestjs/common';

// A domain error with one of the API's error codes; HttpErrorFilter renders it.
// `details` are extra fields inside the error object, e.g. SEAT_UNAVAILABLE's `unavailable`.
// `headers` are set on the response, e.g. RATE_LIMITED's `Retry-After`.
export class ApiError extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
    readonly headers?: Record<string, string>,
  ) {
    super(message, status);
  }
}

// The error format (TASK.md §4). HttpErrorFilter sends it, and an idempotent request stores the
// same object, so a replayed error is byte-identical to the first one.
export function errorBody(code: string, message: string, details?: Record<string, unknown>) {
  return { error: { ...details, code, message } };
}

// 400 INVALID_REQUEST, for any request that fails validation.
export function invalid(message: string) {
  return new ApiError(400, 'INVALID_REQUEST', message);
}
