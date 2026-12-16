import { ApiError } from '../common/api-error';

export function eventNotFound() {
  return new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found');
}
