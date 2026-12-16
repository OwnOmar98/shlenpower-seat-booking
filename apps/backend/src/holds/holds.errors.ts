import { ApiError } from '../common/api-error';

export function invalid(message: string) {
  return new ApiError(400, 'INVALID_REQUEST', message);
}

export function seatUnavailable(unavailable: string[]) {
  return new ApiError(409, 'SEAT_UNAVAILABLE', notFreeMessage(unavailable), { unavailable });
}

function notFreeMessage(ids: string[]) {
  if (ids.length === 1) return `Seat ${ids[0]} is not free`;
  return `Seats ${ids.slice(0, -1).join(', ')} and ${ids.at(-1)} are not free`;
}

export function activeHoldExists() {
  return new ApiError(409, 'ACTIVE_HOLD_EXISTS', 'You already have an active hold for this event');
}

export function holdNotFound() {
  return new ApiError(404, 'HOLD_NOT_FOUND', 'Hold not found');
}

export function holdExpired() {
  return new ApiError(409, 'HOLD_EXPIRED', 'The hold has expired');
}

export function holdNotActive() {
  return new ApiError(409, 'HOLD_NOT_ACTIVE', 'The hold is no longer active');
}
