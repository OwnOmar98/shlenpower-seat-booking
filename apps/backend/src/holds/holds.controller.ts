import { Body, Controller, Delete, HttpCode, Param, Post } from '@nestjs/common';
import { UserId } from '../common/user-id.guard';
import { HoldsService } from './holds.service';

@Controller()
export class HoldsController {
  constructor(private readonly holds: HoldsService) {}

  // Pipeline: PLAN.md §4.1. The X-User-Id guard has already run.
  @Post('events/:eventId/holds')
  @HttpCode(201)
  create(
    @Param('eventId') eventId: string,
    @Body() body: { seatIds?: unknown },
    @UserId() userId: string,
  ) {
    // Step 5: idempotency lookup (§4.6), then the rate limiter (§4.7), go here.
    return this.holds.create(eventId, body?.seatIds, userId);
  }

  // PLAN.md §4.3. Step 5 adds the idempotency lookup before, and the claim inside, the transaction.
  @Post('holds/:holdId/confirm')
  @HttpCode(200)
  confirm(@Param('holdId') holdId: string, @UserId() userId: string) {
    return this.holds.confirm(holdId, userId);
  }

  // PLAN.md §4.4. Seats are left to the worker (A1).
  @Delete('holds/:holdId')
  @HttpCode(204)
  cancel(@Param('holdId') holdId: string, @UserId() userId: string) {
    return this.holds.cancel(holdId, userId);
  }
}
