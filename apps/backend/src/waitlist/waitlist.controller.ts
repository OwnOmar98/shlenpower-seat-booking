import { Body, Controller, Delete, HttpCode, Param, Post } from '@nestjs/common';
import { UserId } from '../common/user-id.guard';
import { WaitlistService } from './waitlist.service';

@Controller()
export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Post('events/:eventId/waitlist')
  @HttpCode(201)
  join(
    @Param('eventId') eventId: string,
    @Body() body: { section?: unknown; count?: unknown },
    @UserId() userId: string,
  ) {
    return this.waitlist.join(eventId, body?.section, body?.count, userId);
  }

  @Delete('waitlist/:entryId')
  @HttpCode(204)
  cancel(@Param('entryId') entryId: string, @UserId() userId: string) {
    return this.waitlist.cancel(entryId, userId);
  }
}
