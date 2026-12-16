// A stored idempotent response (PLAN.md §4.6), sent again exactly as it was first sent.
// A replay is sent through the exception filter: it is thrown, and HttpErrorFilter writes it out
// unchanged, because a handler's return value always gets the route's own status code and a
// replay keeps the stored one (a 409 replays as a 409). It is not an error: a future logging
// filter or interceptor must not treat it as one.
export class Replay extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`replay of a stored ${status} response`);
  }
}
