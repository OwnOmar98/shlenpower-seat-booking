import { Controller, Get, Param } from '@nestjs/common';
import { UserId } from '../common/user-id.guard';
import { EventsService } from './events.service';

@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  list() {
    return this.events.list();
  }

  @Get(':eventId')
  get(@Param('eventId') eventId: string) {
    return this.events.findEvent(eventId);
  }

  @Get(':eventId/seats')
  seats(@Param('eventId') eventId: string, @UserId() userId: string) {
    return this.events.seats(eventId, userId);
  }
}
