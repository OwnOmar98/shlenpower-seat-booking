import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ApiError, errorBody } from './api-error';
import { Replay } from './replay';

// Every error leaves the API as { error: { code, message } }, including Nest's own
// (unknown route) and the body parser's (malformed JSON).
@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const { httpAdapter } = this.adapterHost;
    if (exception instanceof Replay) {
      // Not an error (see Replay): the stored JSON text, sent unchanged, with the Content-Type
      // res.json() sets.
      httpAdapter.setHeader(res, 'Content-Type', 'application/json; charset=utf-8');
      return httpAdapter.reply(res, exception.body, exception.status);
    }
    const { status, code, message, details } = this.describe(exception);
    if (exception instanceof ApiError) {
      for (const [name, value] of Object.entries(exception.headers ?? {})) {
        httpAdapter.setHeader(res, name, value);
      }
    }
    httpAdapter.reply(res, errorBody(code, message, details), status);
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
