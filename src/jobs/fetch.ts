import type { Db } from "../db.js";
import type { RegionsFile } from "../regions.js";
import { type DataSource, type Fetch, fetchDailyRainfall } from "../sources.js";
import { getSubmission, upsertDaily } from "../store.js";

/** The part of the pino logger the jobs use. */
export interface JobLog {
  info: (obj: object, msg: string) => void;
  warn?: (obj: object, msg: string) => void;
  error: (obj: object, msg: string) => void;
}

export interface FetchJobDeps {
  db: Db;
  regions: RegionsFile;
  source: DataSource;
  /** The current time; injected so tests can pin "yesterday". */
  now: () => Date;
  fetchImpl?: Fetch;
  log: JobLog;
}

export interface FetchResult {
  region: string;
  period: number;
  days: number;
  error?: string;
}

/**
 * The fetch job (docs/API.md, "Jobs"): for every season that has started and
 * has no confirmed submission yet, fetches the season's days up to yesterday
 * (UTC) and upserts them. Idempotent. One season failing does not stop the rest.
 */
export async function runFetchJob(deps: FetchJobDeps): Promise<FetchResult[]> {
  const yesterday = new Date(deps.now().getTime() - 86_400_000).toISOString().slice(0, 10);
  const results: FetchResult[] = [];
  for (const season of deps.regions.seasons) {
    if (season.start > yesterday) continue;
    const submission = await getSubmission(deps.db, season.region, season.period);
    if (submission?.status === "confirmed") continue;
    const region = deps.regions.regions.find((r) => r.id === season.region);
    if (!region) continue; // parseRegions guarantees every season's region exists
    const end = season.end < yesterday ? season.end : yesterday;
    try {
      const days = await fetchDailyRainfall(deps.source, region, season.start, end, deps.fetchImpl);
      await upsertDaily(deps.db, region.id, deps.source, days);
      results.push({ region: region.id, period: season.period, days: days.length });
      deps.log.info({ region: region.id, period: season.period, days: days.length }, "fetched rainfall");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({ region: region.id, period: season.period, days: 0, error: message });
      deps.log.error({ region: region.id, period: season.period, err: message }, "fetch failed");
    }
  }
  return results;
}
