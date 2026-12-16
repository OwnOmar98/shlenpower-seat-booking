import { Pool, PoolClient } from 'pg';

// Runs fn in one READ COMMITTED transaction: COMMIT on success, ROLLBACK on any throw.
export async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    client.release();
    return result;
  } catch (err) {
    // A client whose ROLLBACK fails is broken: destroy it instead of returning it to the pool.
    await client.query('ROLLBACK').then(
      () => client.release(),
      (rollbackErr: Error) => client.release(rollbackErr),
    );
    throw err;
  }
}
