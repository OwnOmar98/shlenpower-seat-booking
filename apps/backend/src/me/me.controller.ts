import { Controller, Get } from '@nestjs/common';
import { UserId } from '../common/user-id.guard';
import { MeService } from './me.service';

@Controller('me')
export class MeController {
  constructor(private readonly me: MeService) {}

  @Get()
  get(@UserId() userId: string) {
    return this.me.me(userId);
  }
}
