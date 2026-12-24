import { z } from "zod";
import type { Region } from "./regions.js";

/**
 * Daily rainfall from the two public sources in docs/API.md ("Data sources").
 * Values are tenths of a millimetre, the unit of the `index` contract; `null`
 * marks a day the source reports as missing.
 */

export type DataSource = "open-meteo" | "nasa-power";

export interface DailyRainfall {
  date: string;
  rainfall_mm_x10: number | null;
}

/** Minimal response headers surface needed to inspect `Retry-After`. */
export interface FetchHeaders {
  get(name: string): string | null;
}

/** The subset of `fetch` the sources use, so tests can pass recorded responses. */
export type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers?: FetchHeaders;
  json(): Promise<unknown>;
}>;

export type Sleep = (ms: number) => Promise<void>;

export type RetryLog = (
  entry: { source: DataSource; attempts: number; err: string },
  msg: string,
) => void;

export interface RetryOptions {
  sleep?: Sleep;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  random?: () => number;
  now?: () => number;
  log?: RetryLog;
}

export class SourceError extends Error {
  constructor(source: DataSource, message: string) {
    super(`${source}: ${message}`);
    this.name = "SourceError";
  }
}

const TIMEOUT_MS = 60_000;
const DEFAULT_MAX_ATTEMPTS = 4;
const DEFAULT_BASE_DELAY_MS = 250;
const DEFAULT_MAX_DELAY_MS = 10_000;

const defaultSleep: Sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const defaultRetryLog: RetryLog = (entry, msg) => {
  console.error(msg, JSON.stringify(entry));
};
class HttpStatusFailure extends Error {
  readonly causeError: SourceError;
  readonly retryable: boolean;
  readonly retryAfterMs: number | null;

  constructor(causeError: SourceError, retryable: boolean, retryAfterMs: number | null) {
    super(causeError.message);
    this.causeError = causeError;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}

export function parseRetryAfterMs(
  value: string | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return Math.min(TIMEOUT_MS, Math.ceil(Number(trimmed) * 1000));
  }
  const targetMs = Date.parse(trimmed);
  if (!Number.isNaN(targetMs)) {
    return Math.min(TIMEOUT_MS, Math.max(0, targetMs - nowMs));
  }
  return null;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function isRetryableError(error: Error): boolean {
  if (error instanceof SourceError) {
    return /\bHTTP (?:429|5\d\d)\b/.test(error.message);
  }
  return true;
}

export async function withRetry<T>(
  source: DataSource,
  operation: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const sleep = options.sleep ?? defaultSleep;
  const maxAttempts = Math.max(1, Math.trunc(options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS));
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS);
  const random = options.random ?? Math.random;
  const log = options.log ?? defaultRetryLog;

  let attempt = 0;
  for (;;) {
    attempt += 1;
    try {
      return await operation();
    } catch (raw: unknown) {
      const isHttp = raw instanceof HttpStatusFailure;
      const error = isHttp ? raw.causeError : raw instanceof Error ? raw : new Error(String(raw));
      const retryable = isHttp ? raw.retryable : isRetryableError(error);
      if (!retryable || attempt >= maxAttempts) {
        log({ source, attempts: attempt, err: error.message }, "weather source request failed");
        throw error;
      }
      const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const backoffMs = Math.round(ceiling * (0.5 + 0.5 * random()));
      const delayMs = isHttp && raw.retryAfterMs !== null ? raw.retryAfterMs : backoffMs;
      await sleep(delayMs);
    }
  }
}

/** Millimetres to tenths of a millimetre, rounded to the nearest integer. */
export function toMmX10(mm: number): number {
  return Math.round(mm * 10);
}

const OpenMeteoResponse = z.object({
  daily: z.object({
    time: z.array(z.iso.date()),
    precipitation_sum: z.array(z.number().min(0).nullable()),
  }),
});

const NasaPowerResponse = z.object({
  header: z.object({ fill_value: z.number() }),
  properties: z.object({
    parameter: z.object({ PRECTOTCORR: z.record(z.string().regex(/^\d{8}$/), z.number()) }),
  }),
});

async function getJson(
  source: DataSource,
  fetchImpl: Fetch,
  url: string,
  retry: RetryOptions = {},
): Promise<unknown> {
  const now = retry.now ?? Date.now;
  return withRetry(
    source,
    async () => {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) {
        const error = new SourceError(source, `HTTP ${String(response.status)}`);
        const retryAfterMs = parseRetryAfterMs(response.headers?.get("retry-after"), now());
        throw new HttpStatusFailure(error, isRetryableStatus(response.status), retryAfterMs);
      }
      return response.json();
    },
    retry,
  );
}

function parse<T>(source: DataSource, schema: z.ZodType<T>, json: unknown): T {
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new SourceError(source, `unexpected response: ${result.error.issues[0]?.message ?? ""}`);
  }
  return result.data;
}

/** Open-Meteo historical archive: `daily.precipitation_sum`, in mm. */
export async function fetchOpenMeteo(
  region: Region,
  start: string,
  end: string,
  fetchImpl: Fetch = fetch,
  retry: RetryOptions = {},
): Promise<DailyRainfall[]> {
  const params = new URLSearchParams({
    latitude: String(region.lat),
    longitude: String(region.lon),
    start_date: start,
    end_date: end,
    daily: "precipitation_sum",
    timezone: "UTC",
  });
  const url = `https://archive-api.open-meteo.com/v1/archive?${params.toString()}`;
  const json = await getJson("open-meteo", fetchImpl, url, retry);
  const { daily } = parse("open-meteo", OpenMeteoResponse, json);
  if (daily.time.length !== daily.precipitation_sum.length) {
    throw new SourceError("open-meteo", "dates and values differ in length");
  }
  return daily.time.map((date, i) => {
    const mm = daily.precipitation_sum[i];
    return { date, rainfall_mm_x10: mm == null ? null : toMmX10(mm) };
  });
}

/** NASA POWER daily point data: `PRECTOTCORR`, in mm/day; the fill value marks missing days. */
export async function fetchNasaPower(
  region: Region,
  start: string,
  end: string,
  fetchImpl: Fetch = fetch,
  retry: RetryOptions = {},
): Promise<DailyRainfall[]> {
  const params = new URLSearchParams({
    parameters: "PRECTOTCORR",
    community: "AG",
    latitude: String(region.lat),
    longitude: String(region.lon),
    start: start.replaceAll("-", ""),
    end: end.replaceAll("-", ""),
    format: "JSON",
  });
  const url = `https://power.larc.nasa.gov/api/temporal/daily/point?${params.toString()}`;
  const json = await getJson("nasa-power", fetchImpl, url, retry);
  const data = parse("nasa-power", NasaPowerResponse, json);
  const fill = data.header.fill_value;
  return Object.entries(data.properties.parameter.PRECTOTCORR)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, mm]) => ({
      date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`,
      rainfall_mm_x10: mm === fill || mm < 0 ? null : toMmX10(mm),
    }));
}

export function fetchDailyRainfall(
  source: DataSource,
  region: Region,
  start: string,
  end: string,
  fetchImpl: Fetch = fetch,
  retry: RetryOptions = {},
): Promise<DailyRainfall[]> {
  return source === "open-meteo"
    ? fetchOpenMeteo(region, start, end, fetchImpl, retry)
    : fetchNasaPower(region, start, end, fetchImpl, retry);
}
