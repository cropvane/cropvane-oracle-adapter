import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";

/** PostgreSQL access: the connection pool and the migration runner. */

export type Db = pg.Pool;

export function createDb(databaseUrl: string): Db {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 5 });
  // bigint columns hold ids, periods and timestamps that fit in a JS number.
  pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));
  // Keep dates as YYYY-MM-DD strings instead of local-time Date objects.
  pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);
  return pool;
}

const MIGRATIONS_DIR = new URL("../migrations/", import.meta.url);

/**
 * Applies every `migrations/NNN_name.sql` not yet applied, in order, each in
 * its own transaction. Safe to run concurrently: an advisory lock serializes
 * runners. Returns the names it applied.
 */
export async function migrate(db: Db, dir: URL = MIGRATIONS_DIR): Promise<string[]> {
  const files = readdirSync(dir)
    .filter((name) => /^\d{3}_[a-z0-9_]+\.sql$/.test(name))
    .sort();
  const client = await db.connect();
  const applied: string[] = [];
  try {
    await client.query("SELECT pg_advisory_lock(hashtext('cropvane_migrations'))");
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    const done = new Set(
      (await client.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map(
        (row) => row.name,
      ),
    );
    for (const name of files) {
      if (done.has(name)) continue;
      await client.query("BEGIN");
      try {
        await client.query(readFileSync(new URL(name, dir), "utf8"));
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
      applied.push(name);
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext('cropvane_migrations'))").catch(() => {
      // The connection is being released anyway; the lock ends with the session.
    });
    client.release();
  }
  return applied;
}
