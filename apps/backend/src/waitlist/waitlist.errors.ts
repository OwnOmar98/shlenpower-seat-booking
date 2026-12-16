import { ApiError } from '../common/api-error';

export function alreadyOnWaitlist() {
  return new ApiError(
    409,
    'ALREADY_ON_WAITLIST',
    'You are already waiting for seats in this section',
  );
}

export function entryNotFound() {
  return new ApiError(404, 'WAITLIST_ENTRY_NOT_FOUND', 'Waitlist entry not found');
}

export function entryOffered() {
  return new ApiError(
    409,
    'WAITLIST_ENTRY_OFFERED',
    'This entry already has an offer; cancel the offered hold to drop it',
  );
}
