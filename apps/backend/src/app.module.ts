import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ConfigModule } from './config/config.module';
import { DbModule } from './db/db.module';
import { EventsController } from './events.controller';
import { HealthController } from './health.controller';
import { HoldsController } from './holds.controller';
import { HttpErrorFilter } from './http/http-error.filter';
import { UserIdGuard } from './http/user-id.guard';
import { RedisModule } from './redis.module';

@Module({
  imports: [ConfigModule, DbModule, RedisModule],
  controllers: [HealthController, EventsController, HoldsController],
  providers: [
    { provide: APP_GUARD, useClass: UserIdGuard },
    { provide: APP_FILTER, useClass: HttpErrorFilter },
  ],
})
export class AppModule {}
