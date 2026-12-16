import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ApiError } from './api-error';

// Every error leaves the API as { error: { code, message } }, including Nest's own
// (unknown route) and the body parser's (malformed JSON).
@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const { status, code, message, details } = this.describe(exception);
    const res = host.switchToHttp().getResponse();
    this.adapterHost.httpAdapter.reply(res, { error: { ...details, code, message } }, status);
  }

  private describe(exception: unknown) {
    if (exception instanceof ApiError) {
      const { code, message, details } = exception;
      return { status: exception.getStatus(), code, message, details };
    }
    // Nest's own exceptions, and body-parser errors (they carry a 4xx `status`)
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : ((exception as { status?: unknown })?.status ?? 500);
    if (typeof status === 'number' && status >= 400 && status < 500) {
      const code = status === 404 ? 'NOT_FOUND' : 'INVALID_REQUEST';
      return { status, code, message: (exception as Error).message };
    }
    this.logger.error(exception);
    return { status: 500, code: 'INTERNAL_ERROR', message: 'Internal server error' };
  }
}
