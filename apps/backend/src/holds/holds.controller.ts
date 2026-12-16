import { Body, Controller, Delete, Headers, HttpCode, Param, Post } from '@nestjs/common';
import { UserId } from '../common/user-id.guard';
import { IdempotencyService, idempotentRequest } from '../idempotency/idempotency.service';
import { RateLimitService } from '../rate-limit/rate-limit.service';
import { HoldsService } from './holds.service';

@Controller()
export class HoldsController {
  constructor(
    private readonly holds: HoldsService,
    private readonly idempotency: IdempotencyService,
    private readonly rateLimit: RateLimitService,
  ) {}

  // Pipeline: PLAN.md §4.1. The X-User-Id guard has already run.
  @Post('events/:eventId/holds')
  @HttpCode(201)
  async create(
    @Param('eventId') eventId: string,
    @Body() body: { seatIds?: unknown },
    @UserId() userId: string,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    // Ids lowercased: the same id in capitals is the same request.
    const path = `POST /events/${eventId.toLowerCase()}/holds`;
    const req = idempotentRequest(userId, key, path, body, 201);
    // A replay is answered here, so it never counts toward the limit.
    if (req) await this.idempotency.replayIfSeen(req);
    // The limiter runs before any validation, so a request that ends in 400 still counts (A9).
    await this.rateLimit.checkHold(userId);
    return this.holds.create(eventId, body?.seatIds, userId, req);
  }

  // PLAN.md §4.3, with the idempotency lookup (§4.6) first; there is no rate limit on confirm.
  @Post('holds/:holdId/confirm')
  @HttpCode(200)
  async confirm(
    @Param('holdId') holdId: string,
    @Body() body: unknown,
    @UserId() userId: string,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    const path = `POST /holds/${holdId.toLowerCase()}/confirm`;
    const req = idempotentRequest(userId, key, path, body, 200);
    if (req) await this.idempotency.replayIfSeen(req);
    return this.holds.confirm(holdId, userId, req);
  }

  // PLAN.md §4.4. Seats are left to the worker (A1).
  @Delete('holds/:holdId')
  @HttpCode(204)
  cancel(@Param('holdId') holdId: string, @UserId() userId: string) {
    return this.holds.cancel(holdId, userId);
  }
}
