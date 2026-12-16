import { HttpException } from '@nestjs/common';

// A domain error with one of the API's error codes; HttpErrorFilter renders it.
// `details` are extra fields inside the error object, e.g. SEAT_UNAVAILABLE's `unavailable`.
export class ApiError extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message, status);
  }
}
