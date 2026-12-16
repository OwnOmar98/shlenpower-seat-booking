-- Idempotent responses are stored as their exact JSON text: jsonb reorders object keys, and a replay must be byte-identical to the first response. Existing rows hold that text as a jsonb string.

ALTER TABLE idempotency_keys
  ALTER COLUMN response_body TYPE text USING response_body #>> '{}';
