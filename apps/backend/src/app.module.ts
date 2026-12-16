import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { HttpErrorFilter } from './common/http-error.filter';
import { UserIdGuard } from './common/user-id.guard';
import { ConfigModule } from './config/config.module';
import { DbModule } from './db/db.module';
import { EventsModule } from './events/events.module';
import { HealthModule } from './health/health.module';
import { HoldsModule } from './holds/holds.module';
import { MeModule } from './me/me.module';
import { RedisModule } from './redis/redis.module';
import { WaitlistModule } from './waitlist/waitlist.module';

@Module({
  imports: [
    ConfigModule,
    DbModule,
    RedisModule,
    HealthModule,
    EventsModule,
    HoldsModule,
    WaitlistModule,
    MeModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: UserIdGuard },
    { provide: APP_FILTER, useClass: HttpErrorFilter },
  ],
})
export class AppModule {}
