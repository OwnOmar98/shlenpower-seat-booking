import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module';
import { DbModule } from './db/db.module';
import { HealthController } from './health.controller';
import { RedisModule } from './redis.module';

@Module({
  imports: [ConfigModule, DbModule, RedisModule],
  controllers: [HealthController],
})
export class AppModule {}
