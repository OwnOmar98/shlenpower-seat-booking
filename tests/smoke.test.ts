import { expect, test } from 'vitest';
import { API_URL } from './helpers';

test('/health through nginx reaches both API instances, each with Postgres and Redis up', async () => {
  const responses = await Promise.all(Array.from({ length: 10 }, () => fetch(`${API_URL}/health`)));
  const instances = new Set<string | null>();
  for (const res of responses) {
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ postgres: 'ok', redis: 'ok' });
    instances.add(res.headers.get('x-instance'));
  }
  expect([...instances].sort()).toEqual(['api1', 'api2']);
});
