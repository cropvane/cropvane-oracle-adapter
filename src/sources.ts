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
  json(): Promise<unknown>;
}>;

export class SourceError extends Error {
  constructor(source: DataSource, message: string) {
    super(`${source}: ${message}`);
    this.name = "SourceError";
  }
}

const TIMEOUT_MS = 60_000;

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

async function getJson(source: DataSource, fetchImpl: Fetch, url: string): Promise<unknown> {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) {
    throw new SourceError(source, `HTTP ${String(response.status)}`);
  }
  return response.json();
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
): Promise<DailyRainfall[]> {
  return source === "open-meteo"
    ? fetchOpenMeteo(region, start, end, fetchImpl)
    : fetchNasaPower(region, start, end, fetchImpl);
}
