import type { Db } from "../db.js";
import type { RegionsFile } from "../regions.js";
import type { DataSource } from "../sources.js";
import { type Chain, ContractError, IndexErrorCode } from "../stellar/chain.js";
import { getSubmission, saveSubmission, seasonReadings, type Status } from "../store.js";
import type { JobLog } from "./fetch.js";

export interface SubmitJobDeps {
  db: Db;
  regions: RegionsFile;
  source: DataSource;
  chain: Chain;
  now: () => Date;
  log: JobLog;
  /** Percentage difference above which another oracle's reading triggers a warning (default 25). */
  divergenceWarnPct?: number;
}

export interface SubmitResult {
  region: string;
  period: number;
  status: Status;
  rainfall_mm_x10: number;
  tx_hash?: string;
  error?: string;
}

/**
 * Seconds `observed_at` is set before the sum, so it is never ahead of the
 * ledger the transaction is simulated against (docs/DECISIONS.md).
 */
export const OBSERVED_AT_MARGIN_SECS = 60;

/** Contract errors meaning the index already has this oracle's reading. */
const ALREADY_ON_CHAIN: Record<number, string> = {
  [IndexErrorCode.DuplicateReading]: "already submitted (DuplicateReading)",
  [IndexErrorCode.AlreadyFinalized]: "index already final (AlreadyFinalized)",
};

/**
 * The submit job (docs/API.md, "Jobs"): for every season that has ended, has
 * a value for every day and has no confirmed submission, submits the season
 * total. A missing day blocks the season (docs/DECISIONS.md). The row is
 * saved as pending before the call, so a crash leaves a visible trace and the
 * next run retries; a duplicate on-chain counts as confirmed.
 */
/** Percentage difference between this oracle's reading and another oracle's reading. */
export function divergencePct(ours: number, theirs: number): number {
  if (ours === theirs) return 0;
  if (ours === 0) return 100;
  return (Math.abs(theirs - ours) / Math.abs(ours)) * 100;
}

export async function runSubmitJob(deps: SubmitJobDeps): Promise<SubmitResult[]> {
  const today = deps.now().toISOString().slice(0, 10);
  const results: SubmitResult[] = [];
  for (const season of deps.regions.seasons) {
    if (season.end >= today) continue;
    const existing = await getSubmission(deps.db, season.region, season.period);
    if (existing?.status === "confirmed") continue;
    const readings = await seasonReadings(deps.db, season, deps.source);
    if (readings.total_mm_x10 === null) {
      const missing = readings.days.filter((day) => day.rainfall_mm_x10 === null).length;
      deps.log.info({ region: season.region, period: season.period, missing }, "season incomplete, not submitting");
      continue;
    }

    const base = {
      region: season.region,
      period: season.period,
      rainfall_mm_x10: readings.total_mm_x10,
      observed_at: Math.floor(deps.now().getTime() / 1000) - OBSERVED_AT_MARGIN_SECS,
    };
    await saveSubmission(deps.db, { ...base, tx_hash: null, status: "pending", error: null });
    let result: SubmitResult;
    try {
      const tx_hash = await deps.chain.submitReading(base);
      result = { ...base, status: "confirmed", tx_hash };
      await saveSubmission(deps.db, { ...base, tx_hash, status: "confirmed", error: null });
      deps.log.info({ ...base, tx_hash }, "submitted reading");
    } catch (error) {
      const note = error instanceof ContractError ? ALREADY_ON_CHAIN[error.code] : undefined;
      const status: Status = note ? "confirmed" : "failed";
      const message = note ?? (error instanceof Error ? error.message : String(error));
      result = { ...base, status, error: message };
      await saveSubmission(deps.db, { ...base, tx_hash: null, status, error: message });
      if (note) deps.log.info({ ...base, note }, "reading already on-chain");
      else deps.log.error({ ...base, err: message }, "submit failed");
    }
    if (result.status === "confirmed") {
      const threshold = deps.divergenceWarnPct ?? 25;
      try {
        const onChain = await deps.chain.readings(season.region, season.period);
        const warnings: string[] = [];
        for (const other of onChain) {
          if (other.oracle === deps.chain.oracle) continue;
          const pct = divergencePct(base.rainfall_mm_x10, other.rainfall_mm_x10);
          if (pct > threshold) {
            const pctRounded = Number(pct.toFixed(1));
            const warnFn = deps.log.warn ?? deps.log.info;
            warnFn(
              {
                region: season.region,
                period: season.period,
                other_oracle: other.oracle,
                ours_mm_x10: base.rainfall_mm_x10,
                theirs_mm_x10: other.rainfall_mm_x10,
                divergence_pct: pctRounded,
              },
              "other oracle reading diverges",
            );
            warnings.push(
              `divergence ${String(pctRounded)}% vs ${other.oracle} (ours=${String(base.rainfall_mm_x10)}, theirs=${String(other.rainfall_mm_x10)})`,
            );
          }
        }
        if (warnings.length > 0) {
          const combined = [result.error, ...warnings].filter(Boolean).join("; ");
          result = { ...result, error: combined };
          await saveSubmission(deps.db, {
            ...base,
            tx_hash: result.tx_hash ?? null,
            status: result.status,
            error: combined,
          });
        }
      } catch (readError) {
        deps.log.error(
          { region: season.region, period: season.period, err: readError instanceof Error ? readError.message : String(readError) },
          "failed to check other oracle readings",
        );
      }
    }
    results.push(result);
  }
  return results;
}
