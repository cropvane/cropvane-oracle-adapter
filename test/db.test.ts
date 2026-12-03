import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Db, migrate } from "../src/db.js";
import { TEST_DATABASE_URL, testDb } from "./helpers.js";

describe.skipIf(!TEST_DATABASE_URL)("migrate", () => {
  let db: Db;
  let drop: () => Promise<void>;

  beforeAll(async () => {
    ({ db, drop } = await testDb());
  });
  afterAll(() => drop());

  it("creates the four tables from docs/API.md", async () => {
    const { rows } = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = current_schema() ORDER BY table_name`,
    );
    expect(rows.map((row) => row.table_name)).toEqual([
      "cursor",
      "rainfall_daily",
      "schema_migrations",
      "settlements",
      "submissions",
    ]);
  });

  it("records what it applied and does nothing the second time", async () => {
    const { rows } = await db.query<{ name: string }>("SELECT name FROM schema_migrations");
    expect(rows.map((row) => row.name)).toEqual(["001_init.sql"]);
    expect(await migrate(db)).toEqual([]);
  });

  it("enforces the constraints", async () => {
    await expect(
      db.query(
        "INSERT INTO rainfall_daily (region, date, source, rainfall_mm_x10) VALUES ('KE', '2025-03-01', 'weather-channel', 1)",
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.query(
        "INSERT INTO rainfall_daily (region, date, source, rainfall_mm_x10) VALUES ('KE', '2025-03-01', 'open-meteo', -1)",
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.query(
        "INSERT INTO submissions (region, period, rainfall_mm_x10, observed_at, status) VALUES ('KE', 1, 1, 1, 'lost')",
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("keeps dates as strings and bigints as numbers", async () => {
    await db.query(
      "INSERT INTO rainfall_daily (region, date, source, rainfall_mm_x10) VALUES ('KE', '2025-03-01', 'open-meteo', NULL)",
    );
    await db.query("INSERT INTO cursor (name, value) VALUES ('x', 4294967296)");
    const day = await db.query<{ date: unknown; rainfall_mm_x10: unknown }>(
      "SELECT date, rainfall_mm_x10 FROM rainfall_daily",
    );
    expect(day.rows).toEqual([{ date: "2025-03-01", rainfall_mm_x10: null }]);
    const cursor = await db.query<{ value: unknown }>("SELECT value FROM cursor");
    expect(cursor.rows[0]?.value).toBe(4294967296);
  });
});
