import { Controller, Get, Inject } from '@nestjs/common';
import Redis from 'ioredis';
import { Pool } from 'pg';

@Controller()
export class HealthController {
  constructor(
    @Inject(Pool) private readonly pool: Pool,
    @Inject(Redis) private readonly redis: Redis,
  ) {}

  // Always 200, as the API spec requires; the body says which connection is down.
  @Get('health')
  async health() {
    const [postgres, redis] = await Promise.all([
      this.pool.query('SELECT 1').then(
        () => 'ok',
        () => 'down',
      ),
      this.redis.ping().then(
        () => 'ok',
        () => 'down',
      ),
    ]);
    return { postgres, redis };
  }
}
