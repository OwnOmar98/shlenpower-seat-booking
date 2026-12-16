import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { Config } from '../config/config.module';

@Global()
@Module({
  providers: [
    {
      provide: Pool,
      inject: [Config],
      useFactory: (config: Config) => {
        const pool = new Pool({
          connectionString: config.databaseUrl,
          max: config.pgPoolSize,
          connectionTimeoutMillis: 2000,
        });
        // An idle client that loses its connection emits 'error'; unhandled, it kills the process.
        pool.on('error', (err) => new Logger('DbModule').error(`idle pg client: ${err.message}`));
        return pool;
      },
    },
  ],
  exports: [Pool],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(Pool) private readonly pool: Pool) {}

  onApplicationShutdown() {
    return this.pool.end();
  }
}
