import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../idempotency/idempotency.module';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { HoldsController } from './holds.controller';
import { HoldsService } from './holds.service';

@Module({
  imports: [IdempotencyModule, RateLimitModule],
  controllers: [HoldsController],
  providers: [HoldsService],
})
export class HoldsModule {}
