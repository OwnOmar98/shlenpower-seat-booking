import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { required } from '../config/config.module';

@Global()
@Module({
  providers: [
    {
      provide: Redis,
      // Fail a command after one reconnect attempt instead of queueing it forever, and after 1 s
      // when Redis is reachable but not answering (the limiter turns both into a 503, A21).
      useFactory: () =>
        new Redis(required('REDIS_URL'), { maxRetriesPerRequest: 1, commandTimeout: 1000 }),
    },
  ],
  exports: [Redis],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(Redis) private readonly redis: Redis) {}

  onApplicationShutdown() {
    this.redis.disconnect();
  }
}
