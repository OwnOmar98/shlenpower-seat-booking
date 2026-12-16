// The seeded event (A16). Never "the first event": GET /events grows with every test run.
export const EVENT_ID = '00000000-0000-4000-8000-000000000001';

export type SeatStatus = 'free' | 'held' | 'booked' | 'mine';
export type Seat = {
  seatId: string;
  section: string;
  row: number;
  number: number;
  status: SeatStatus;
};
export type Event = {
  id: string;
  name: string;
  startsAt: string;
  timezone: string;
  sections: string[];
};
export type ActiveHold = {
  holdId: string;
  seatIds: string[];
  expiresAt: string;
  fromWaitlist: boolean;
};
export type Me = {
  activeHold: ActiveHold | null;
  bookings: { bookingId: string; seatIds: string[]; createdAt: string }[];
  waitlist: {
    entryId: string;
    section: string;
    count: number;
    status: 'waiting' | 'offered' | 'cancelled';
    position: number | null;
  }[];
};

// code is an API error code, or one of the page's own: NETWORK_ERROR (no response), TIMEOUT
// (a GET with no answer in 5 s),
// GATEWAY_ERROR (a non-JSON 5xx: nginx's HTML 502/504, or Next's proxy failing) and BAD_RESPONSE (any other non-JSON body).
export type ApiFailure = { code: string; retryAfter?: number; unavailable?: string[] };
export type Result<T> = { ok: true; data: T } | ({ ok: false } & ApiFailure);

// fetch refuses header values outside latin1, so the name goes as its UTF-8 bytes, one char per
// byte; the API's X-User-Id guard decodes them back (A13, A37).
function userHeader(name: string) {
  return String.fromCharCode(...new TextEncoder().encode(name));
}

// Same origin: next.config.mjs rewrites /api/* to nginx.
export async function api<T>(
  user: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<Result<T>> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      cache: 'no-store',
      // GETs only: POSTs and DELETEs carry no Idempotency-Key, so a timed-out one may still
      // have happened and must not look retryable.
      signal: method === 'GET' ? AbortSignal.timeout(5000) : undefined,
      headers: {
        'X-User-Id': userHeader(user),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    return { ok: false, code: (e as Error).name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERROR' };
  }
  if (res.status === 204) return { ok: true, data: undefined as T };
  let json: unknown;
  try {
    json = await res.json();
  } catch (e) {
    if ((e as Error).name === 'TimeoutError') return { ok: false, code: 'TIMEOUT' };
    json = undefined;
  }
  if (res.ok && json !== undefined) return { ok: true, data: json as T };
  const error = (json as { error?: { code?: unknown; unavailable?: unknown } } | undefined)?.error;
  if (typeof error?.code !== 'string') {
    return {
      ok: false,
      code: res.status >= 500 ? 'GATEWAY_ERROR' : 'BAD_RESPONSE',
    };
  }
  const retryAfter = Number(res.headers.get('Retry-After'));
  return {
    ok: false,
    code: error.code,
    retryAfter: retryAfter > 0 ? retryAfter : undefined,
    unavailable: Array.isArray(error.unavailable) ? error.unavailable : undefined,
  };
}

// The same 1-50 rule as the guard: code points, after trimming spaces at both ends.
export function validName(name: string) {
  const n = [...name.trim()].length;
  return n >= 1 && n <= 50;
}
