import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ReleaseService } from './worker/release.service';
import { SweeperService } from './worker/sweeper.service';
import { WorkerModule } from './worker/worker.module';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  const faultHoldId = process.env.FAULT_KILL_HOLD_ID;
  if (faultHoldId) {
    // T3 SIGKILL variant only (PLAN.md §1); compose never sets it. Releases that one hold and
    // dies after the first offer's writes, before COMMIT. The sweeper (and with it the
    // idempotency key cleanup) is never started. Exits 0 if releaseHold returns: the hold was
    // already released or not due.
    await app.get(ReleaseService).releaseHold(faultHoldId, {
      afterFirstOffer: () => {
        process.kill(process.pid, 'SIGKILL');
      },
    });
    await app.close();
    return;
  }
  app.enableShutdownHooks();
  app.get(SweeperService).start();
}

void bootstrap();
