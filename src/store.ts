import type { Db } from "./db.js";
import { seasonDays, type Season } from "./regions.js";
import type { DailyRainfall, DataSource } from "./sources.js";

/** Reads and writes of the tables in docs/API.md ("Database"). */

/**
 * Stores fetched days. A day the source now reports as missing never
 * overwrites a value already stored.
 */
export async function upsertDaily(
  db: Db,
  region: string,
  source: DataSource,
  days: DailyRainfall[],
): Promise<void> {
  if (days.length === 0) return;
  await db.query(
    `INSERT INTO rainfall_daily (region, date, source, rainfall_mm_x10)
     SELECT $1, day.date, $2, day.value
       FROM unnest($3::date[], $4::integer[]) AS day(date, value)
     ON CONFLICT (region, date, source) DO UPDATE
       SET rainfall_mm_x10 = COALESCE(EXCLUDED.rainfall_mm_x10, rainfall_daily.rainfall_mm_x10),
           fetched_at = now()`,
    [region, source, days.map((day) => day.date), days.map((day) => day.rainfall_mm_x10)],
  );
}

export interface SeasonReadings {
  days: DailyRainfall[];
  /** Every day of the season has a value. */
  complete: boolean;
  /** Sum of the season in tenths of a mm, or null until complete. */
  total_mm_x10: number | null;
}

/** Every day of `season` from this source; days never fetched count as missing. */
export async function seasonReadings(
  db: Db,
  season: Season,
  source: DataSource,
): Promise<SeasonReadings> {
  const { rows } = await db.query<{ date: string; rainfall_mm_x10: number | null }>(
    `SELECT date, rainfall_mm_x10 FROM rainfall_daily
      WHERE region = $1 AND source = $2 AND date BETWEEN $3 AND $4`,
    [season.region, source, season.start, season.end],
  );
  const stored = new Map(rows.map((row) => [row.date, row.rainfall_mm_x10]));
  const days = seasonDays(season).map((date) => ({
    date,
    rainfall_mm_x10: stored.get(date) ?? null,
  }));
  const complete = days.every((day) => day.rainfall_mm_x10 !== null);
  const total = complete ? days.reduce((sum, day) => sum + (day.rainfall_mm_x10 ?? 0), 0) : null;
  return { days, complete, total_mm_x10: total };
}

export type Status = "pending" | "confirmed" | "failed";

export interface Submission {
  region: string;
  period: number;
  rainfall_mm_x10: number;
  observed_at: number;
  tx_hash: string | null;
  status: Status;
  error: string | null;
  created_at: string;
}

const SUBMISSION_COLUMNS =
  "region, period, rainfall_mm_x10, observed_at, tx_hash, status, error, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at";

export async function getSubmission(
  db: Db,
  region: string,
  period: number,
): Promise<Submission | null> {
  const { rows } = await db.query<Submission>(
    `SELECT ${SUBMISSION_COLUMNS} FROM submissions WHERE region = $1 AND period = $2`,
    [region, period],
  );
  return rows[0] ?? null;
}

/** Inserts or replaces the submission for (region, period). */
export async function saveSubmission(
  db: Db,
  submission: Omit<Submission, "created_at">,
): Promise<void> {
  await db.query(
    `INSERT INTO submissions (region, period, rainfall_mm_x10, observed_at, tx_hash, status, error)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (region, period) DO UPDATE
       SET rainfall_mm_x10 = EXCLUDED.rainfall_mm_x10, observed_at = EXCLUDED.observed_at,
           tx_hash = EXCLUDED.tx_hash, status = EXCLUDED.status, error = EXCLUDED.error,
           created_at = now()`,
    [
      submission.region,
      submission.period,
      submission.rainfall_mm_x10,
      submission.observed_at,
      submission.tx_hash,
      submission.status,
      submission.error,
    ],
  );
}
