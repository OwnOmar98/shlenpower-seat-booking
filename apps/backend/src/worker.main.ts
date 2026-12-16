import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { SweeperService } from './worker/sweeper.service';
import { WorkerModule } from './worker/worker.module';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  app.get(SweeperService).start();
}

void bootstrap();
