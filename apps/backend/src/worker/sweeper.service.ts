import { BeforeApplicationShutdown, Inject, Injectable, Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { Config } from '../config/config.module';
import { withTransaction } from '../db/transaction';
import { ReleaseService } from './release.service';

const POLL_MS = 500;
const MAX_ATTEMPTS = 3;

// PLAN.md §4.5 sweeper loop: one hold per transaction, SKIP LOCKED so the two workers never
// wait on each other. A hold that fails 3 times is skipped by this process (A25).
@Injectable()
export class SweeperService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(SweeperService.name);
  private readonly attempts = new Map<string, number>();
  private readonly poisoned = new Set<string>();
  private stopped = false;
  private running?: Promise<void>;
  private wake?: () => void;

  constructor(
    private readonly config: Config,
    private readonly release: ReleaseService,
    @Inject(Pool) private readonly pool: Pool,
  ) {}

  start() {
    this.logger.log(`${this.config.instanceId}: sweeper started`);
    this.running = this.loop();
  }

  // Not onApplicationShutdown: Nest runs that on DbModule first, which would end the pool
  // under an in-flight release.
  async beforeApplicationShutdown() {
    this.stopped = true;
    this.wake?.();
    await this.running;
  }

  private async loop() {
    while (!this.stopped) {
      // Keep draining while there is work; sleep only when idle or after an error.
      if (!(await this.tick()) && !this.stopped) await this.sleep(POLL_MS);
    }
  }

  private async tick() {
    let id: string | undefined;
    try {
      const released = await withTransaction(this.pool, async (client) => {
        id = await this.release.claimNext(client, [...this.poisoned]);
        return id !== undefined && this.release.releaseSteps(client, id);
      });
      if (id !== undefined) this.attempts.delete(id);
      // Logged after COMMIT, so each line is a release that happened.
      if (released) this.logger.log(`${this.config.instanceId}: released hold ${id}`);
      return id !== undefined;
    } catch (err) {
      if (id === undefined) {
        this.logger.error(`${this.config.instanceId}: sweep failed: ${(err as Error).message}`);
        return false;
      }
      const n = (this.attempts.get(id) ?? 0) + 1;
      this.attempts.set(id, n);
      if (n >= MAX_ATTEMPTS) this.poisoned.add(id);
      this.logger.error(
        `${this.config.instanceId}: release of hold ${id} failed (attempt ${n}` +
          `${n >= MAX_ATTEMPTS ? ', skipping it from now on' : ''}): ${(err as Error).message}`,
      );
      return false;
    }
  }

  private sleep(ms: number) {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }
}
