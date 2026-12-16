import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module';
import { DbModule } from '../db/db.module';
import { IdempotencyModule } from '../idempotency/idempotency.module';
import { ReleaseService } from './release.service';
import { SweeperService } from './sweeper.service';

@Module({
  imports: [ConfigModule, DbModule, IdempotencyModule],
  providers: [ReleaseService, SweeperService],
})
export class WorkerModule {}
