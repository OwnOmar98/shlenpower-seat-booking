import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module';
import { DbModule } from '../db/db.module';
import { SweeperService } from './sweeper.service';

@Module({
  imports: [ConfigModule, DbModule],
  providers: [SweeperService],
})
export class WorkerModule {}
