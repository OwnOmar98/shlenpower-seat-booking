import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { Config } from '../config/config.module';

// Stub for build step 1: only logs. The release loop arrives in step 4.
@Injectable()
export class SweeperService implements OnApplicationShutdown {
  private readonly logger = new Logger(SweeperService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly config: Config) {}

  start() {
    this.logger.log(`${this.config.instanceId}: sweeper started (stub)`);
    this.timer = setInterval(
      () => this.logger.log(`${this.config.instanceId}: sweeper tick (stub)`),
      5000,
    );
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }
}
