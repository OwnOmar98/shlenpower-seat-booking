import { Global, Module } from '@nestjs/common';

export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export class Config {
  readonly instanceId = required('INSTANCE_ID');
  readonly databaseUrl = required('DATABASE_URL');
  readonly pgPoolSize = positiveInt('PG_POOL_SIZE');
}

function positiveInt(name: string): number {
  const value = Number(required(name));
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer, got "${process.env[name]}"`);
  }
  return value;
}

@Global()
@Module({ providers: [Config], exports: [Config] })
export class ConfigModule {}
