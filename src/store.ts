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

/** Reads a named cursor, or `fallback` if it was never set. */
export async function getCursor(db: Db, name: string, fallback: number): Promise<number> {
  const { rows } = await db.query<{ value: number }>("SELECT value FROM cursor WHERE name = $1", [name]);
  return rows[0]?.value ?? fallback;
}

export async function setCursor(db: Db, name: string, value: number): Promise<void> {
  await db.query(
    `INSERT INTO cursor (name, value) VALUES ($1, $2)
     ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`,
    [name, value],
  );
}

export interface Settlement {
  policy_id: number;
  tx_hash: string | null;
  status: Status;
  error: string | null;
}

/** Inserts or replaces the keeper's record for a policy. */
export async function saveSettlement(db: Db, settlement: Settlement): Promise<void> {
  await db.query(
    `INSERT INTO settlements (policy_id, tx_hash, status, error) VALUES ($1, $2, $3, $4)
     ON CONFLICT (policy_id) DO UPDATE
       SET tx_hash = EXCLUDED.tx_hash, status = EXCLUDED.status, error = EXCLUDED.error,
           created_at = now()`,
    [settlement.policy_id, settlement.tx_hash, settlement.status, settlement.error],
  );
}

export async function getSettlement(db: Db, policyId: number): Promise<Settlement | null> {
  const { rows } = await db.query<Settlement>(
    "SELECT policy_id, tx_hash, status, error FROM settlements WHERE policy_id = $1",
    [policyId],
  );
  return rows[0] ?? null;
}

export interface SubmissionPage {
  items: Submission[];
  next_cursor: string | null;
}

interface PageKey {
  created_at: string;
  region: string;
  period: number;
}

const encodeKey = (key: PageKey) => Buffer.from(JSON.stringify(key)).toString("base64url");

/** Decodes a `next_cursor`, or returns null if it is not one this service made. */
export function decodeSubmissionCursor(cursor: string): PageKey | null {
  try {
    const key = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Partial<PageKey>;
    return typeof key.created_at === "string" &&
      !Number.isNaN(Date.parse(key.created_at)) &&
      typeof key.region === "string" &&
      Number.isInteger(key.period)
      ? (key as PageKey)
      : null;
  } catch {
    return null;
  }
}

/**
 * Submissions newest first, keyset-paginated on (created_at desc, region,
 * period) so pages stay stable while rows are added.
 */
export async function listSubmissions(
  db: Db,
  query: { status?: Status; limit: number; after?: PageKey },
): Promise<SubmissionPage> {
  const { rows } = await db.query<Submission & { page_at: string }>(
    `SELECT ${SUBMISSION_COLUMNS},
            to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS page_at
       FROM submissions
      WHERE ($1::text IS NULL OR status = $1)
        AND ($2::timestamptz IS NULL
             OR created_at < $2
             OR (created_at = $2 AND (region > $3 OR (region = $3 AND period > $4))))
      ORDER BY submissions.created_at DESC, region, period
      LIMIT $5`,
    [query.status ?? null, query.after?.created_at ?? null, query.after?.region ?? null, query.after?.period ?? null, query.limit + 1],
  );
  const more = rows.length > query.limit;
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => ({
      region: row.region,
      period: row.period,
      rainfall_mm_x10: row.rainfall_mm_x10,
      observed_at: row.observed_at,
      tx_hash: row.tx_hash,
      status: row.status,
      error: row.error,
      created_at: row.created_at,
    })),
    next_cursor: more && last ? encodeKey({ created_at: last.page_at, region: last.region, period: last.period }) : null,
  };
}

/** Latest `fetched_at` (UTC ISO-8601) per region stored in `rainfall_daily`. */
export async function lastFetchByRegion(db: Db): Promise<Map<string, string>> {
  const { rows } = await db.query<{ region: string; last_fetch_at: string }>(
    `SELECT region,
            to_char(MAX(fetched_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_fetch_at
       FROM rainfall_daily
      GROUP BY region`,
  );
  return new Map(rows.map((row) => [row.region, row.last_fetch_at]));
}
