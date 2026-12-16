import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { required } from '../config/config.module';

@Global()
@Module({
  providers: [
    {
      provide: Redis,
      // fail a command after one reconnect attempt instead of queueing it forever
      useFactory: () => new Redis(required('REDIS_URL'), { maxRetriesPerRequest: 1 }),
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
