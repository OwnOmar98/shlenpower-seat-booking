import { Client } from 'pg';
import { SEED_EVENT_ID } from './seed-event';

async function seed() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO events (id, name, starts_at, timezone)
       VALUES ($1, 'Summer Concert', TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman', 'Asia/Amman')
       ON CONFLICT (id) DO NOTHING`,
      [SEED_EVENT_ID],
    );
    const seats = await client.query(
      `INSERT INTO seats (event_id, section, row_number, seat_number)
       SELECT $1, s, r, n
       FROM unnest(ARRAY['A','B','C','D','E']) s, generate_series(1, 10) r, generate_series(1, 10) n
       ON CONFLICT DO NOTHING`,
      [SEED_EVENT_ID],
    );
    await client.query('COMMIT');
    console.log(`seed: event ${SEED_EVENT_ID}, ${seats.rowCount} seats inserted`);
  } finally {
    await client.end();
  }
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
