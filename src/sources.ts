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

/** The subset of `fetch` the sources use, so tests can pass recorded responses. */
export type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

export interface RetryLogger {
  warn?: (obj: object, msg: string) => void;
  error?: (obj: object, msg: string) => void;
}

export interface RetryOptions {
  /** Maximum total attempts including the initial try (default 4). */
  maxAttempts?: number;
  /** Base delay in ms for exponential backoff (default 500). */
  baseDelayMs?: number;
  /** Upper bound in ms for computed backoff or Retry-After delay (default 30_000). */
  maxDelayMs?: number;
  /** Injectable sleep function so tests stay fast. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable PRNG in [0, 1) for deterministic jitter tests. */
  random?: () => number;
  /** Optional logger; final failure is logged once. */
  log?: RetryLogger;
}

export class SourceError extends Error {
  constructor(source: DataSource, message: string) {
    super(`${source}: ${message}`);
    this.name = "SourceError";
  }
}

class HttpFailure extends Error {
  readonly error: SourceError;
  readonly status: number;
  readonly retryAfterMs: number | undefined;

  constructor(error: SourceError, status: number, retryAfterMs?: number) {
    super(error.message);
    this.error = error;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const TIMEOUT_MS = 60_000;
const DEFAULT_MAX_ATTEMPTS = 4;
const DEFAULT_BASE_DELAY_MS = 500;
const DEFAULT_MAX_DELAY_MS = 30_000;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Parses an HTTP `Retry-After` header (delta-seconds or HTTP-date) into ms, or undefined. */
export function parseRetryAfterMs(header: string | null | undefined, nowMs = Date.now()): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1_000;
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - nowMs);
  }
  return undefined;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status < 600);
}

/**
 * Runs `fn` with exponential backoff + jitter on transient failures (timeouts,
 * network errors, HTTP 429, HTTP 5xx). Never retries other 4xx errors.
 * Honours `Retry-After` when present and logs final failure once if a logger is provided.
 */
export async function withRetry<T>(
  source: DataSource,
  fn: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const maxDelayMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;

  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (caught) {
      const httpFailure = caught instanceof HttpFailure ? caught : undefined;
      const originalError: unknown = httpFailure ? httpFailure.error : caught;
      const retryable = httpFailure
        ? isRetryableStatus(httpFailure.status)
        : caught instanceof Error && !(caught instanceof SourceError);

      if (!retryable || attempt >= maxAttempts) {
        const message = originalError instanceof Error ? originalError.message : String(originalError);
        options.log?.error?.({ source, attempt, err: message }, "weather source request failed");
        throw originalError;
      }

      const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jittered = Math.round(expDelay * (0.5 + random() * 0.5));
      const delayMs =
        httpFailure?.retryAfterMs !== undefined
          ? Math.min(maxDelayMs, Math.max(0, httpFailure.retryAfterMs))
          : jittered;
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
  retry?: RetryOptions,
): Promise<unknown> {
  return withRetry(
    source,
    async () => {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) {
        const retryAfterMs = parseRetryAfterMs(response.headers?.get("retry-after"));
        throw new HttpFailure(
          new SourceError(source, `HTTP ${String(response.status)}`),
          response.status,
          retryAfterMs,
        );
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
  retry?: RetryOptions,
): Promise<DailyRainfall[]> {
  const params = new URLSearchParams({
    latitude: String(region.lat),
    longitude: String(region.lon),
    start_date: start,
    end_date: end,
    daily: "precipitation_sum",
    timezone: "UTC",
  });
  const json = await getJson(
    "open-meteo",
    fetchImpl,
    `https://archive-api.open-meteo.com/v1/archive?${params.toString()}`,
    retry,
  );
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
  retry?: RetryOptions,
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
  const json = await getJson(
    "nasa-power",
    fetchImpl,
    `https://power.larc.nasa.gov/api/temporal/daily/point?${params.toString()}`,
    retry,
  );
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
  retry?: RetryOptions,
): Promise<DailyRainfall[]> {
  return source === "open-meteo"
    ? fetchOpenMeteo(region, start, end, fetchImpl, retry)
    : fetchNasaPower(region, start, end, fetchImpl, retry);
}
