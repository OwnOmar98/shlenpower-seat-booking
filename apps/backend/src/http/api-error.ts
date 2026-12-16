import { HttpException } from '@nestjs/common';

// A domain error with one of the API's error codes; HttpErrorFilter renders it.
export class ApiError extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
  ) {
    super(message, status);
  }
}
