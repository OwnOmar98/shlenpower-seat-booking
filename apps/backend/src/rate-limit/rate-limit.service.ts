import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { rateLimited, rateLimiterUnavailable } from './rate-limit.errors';

const LIMIT = 10;
const WINDOW_MS = 60_000;

// PLAN.md §4.7: a sliding window in one atomic script, on Redis's clock, so every API instance
// counts against the same window. Returns 0 when allowed, else Retry-After in whole seconds.
// ARGV: unique member suffix, limit, window in ms.
const SCRIPT = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local window = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', '(' .. (now - window))
if redis.call('ZCARD', KEYS[1]) < tonumber(ARGV[2]) then
  redis.call('ZADD', KEYS[1], now, now .. ':' .. ARGV[1])
  redis.call('PEXPIRE', KEYS[1], window)
  return 0
end
local oldest = tonumber(redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')[2])
return math.max(1, math.ceil((oldest + window - now) / 1000))
`;

@Injectable()
export class RateLimitService {
  private readonly logger = new Logger(RateLimitService.name);

  constructor(@Inject(Redis) private readonly redis: Redis) {}

  // Counts this hold request for the user; throws 429 over the limit (not counted), 503 if Redis is down.
  async checkHold(userId: string) {
    let retryAfter: number;
    try {
      retryAfter = (await this.redis.eval(
        SCRIPT,
        1,
        `rl:hold:${userId}`,
        randomUUID(),
        LIMIT,
        WINDOW_MS,
      )) as number;
    } catch (err) {
      this.logger.error(`rate limiter: ${(err as Error).message}`);
      throw rateLimiterUnavailable();
    }
    if (retryAfter > 0) throw rateLimited(retryAfter);
  }
}
