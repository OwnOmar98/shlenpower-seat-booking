import { API_URL } from './helpers';

// Fail fast with a clear message when the compose stack is not running.
export default async function setup() {
  try {
    await fetch(`${API_URL}/health`);
  } catch {
    throw new Error(`API not reachable at ${API_URL}. Start the stack first: docker compose up`);
  }
}
