import { CanActivate, ExecutionContext, Injectable, createParamDecorator } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import { HealthController } from '../health/health.controller';
import { ApiError } from './api-error';

type UserRequest = IncomingMessage & { userId?: string };

// ignoreBOM keeps a leading BOM: stripping it would make "\uFEFFa" the same user as "a".
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// PLAN.md §4.1 step 1: X-User-Id is 1-50 code points after decoding. Node has already trimmed
// spaces at both ends of the value.
// /health is exempt: Docker's healthcheck calls it without a user.
@Injectable()
export class UserIdGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    if (context.getClass() === HealthController) return true;
    const req = context.switchToHttp().getRequest<UserRequest>();
    const userId = decode(req.headers['x-user-id']);
    const length = userId === undefined ? 0 : [...userId].length;
    if (length < 1 || length > 50) {
      throw new ApiError(400, 'INVALID_REQUEST', 'X-User-Id header must be 1 to 50 characters');
    }
    req.userId = userId;
    return true;
  }
}

// Node reads header values as latin1, so a UTF-8 name arrives as one char per byte.
// Recover the UTF-8 text; bytes that are not valid UTF-8 keep their latin1 reading.
function decode(raw: string | string[] | undefined) {
  if (typeof raw !== 'string') return raw?.join(', ');
  try {
    return utf8.decode(Buffer.from(raw, 'latin1'));
  } catch {
    return raw;
  }
}

// The validated, decoded X-User-Id. Controllers read it here, never from the raw header.
export const UserId = createParamDecorator(
  (_: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<UserRequest>().userId!,
);
