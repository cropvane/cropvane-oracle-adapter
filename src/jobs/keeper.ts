import type { Db } from "../db.js";
import {
  ArchivedError,
  type Chain,
  ContractError,
  PolicyErrorCode,
  type PolicyView,
  type ProductView,
} from "../stellar/chain.js";
import { getCursor, saveSettlement, setCursor, type Status } from "../store.js";
import type { JobLog } from "./fetch.js";

/** Lowest policy id that may still be unsettled (docs/API.md, "Database"). */
export const KEEPER_CURSOR = "keeper_first_open_policy";

export interface KeeperJobDeps {
  db: Db;
  chain: Chain;
  now: () => Date;
  log: JobLog;
  /** Stops a run after this many policies so one run stays short. */
  maxPolicies?: number;
}

export interface KeeperResult {
  policy_id: number;
  status: Status;
  tx_hash?: string;
  error?: string;
}

export interface KeeperRun {
  settled: KeeperResult[];
  /** The cursor after the run. */
  cursor: number;
}

/**
 * The keeper job (docs/API.md, "Jobs"): walks policies from the cursor until
 * an id returns nothing, settles every unsettled one whose season has ended
 * and whose index is final, and moves the cursor past the leading settled
 * ids. Anyone may settle, so a policy another keeper settled first
 * (AlreadySettled) counts as settled.
 */
export async function runKeeperJob(deps: KeeperJobDeps): Promise<KeeperRun> {
  const nowUnix = Math.floor(deps.now().getTime() / 1000);
  const start = await getCursor(deps.db, KEEPER_CURSOR, 1);
  const maxPolicies = deps.maxPolicies ?? 500;
  const products = new Map<string, ProductView | null>();
  const finals = new Map<string, number | null>();
  const settled: KeeperResult[] = [];

  let cursor = start;
  let leading = true; // every id from `start` to here is settled
  for (let id = start; id < start + maxPolicies; id++) {
    const policy = await readPolicy(id);
    if (policy === null) break;
    let done = false;
    if (policy !== "restore_failed") {
      done = policy.settled;
      if (!done) done = await trySettle(id, policy.product);
    }
    if (leading && done) cursor = id + 1;
    else leading = false;
  }
  if (cursor !== start) await setCursor(deps.db, KEEPER_CURSOR, cursor);
  return { settled, cursor };

  async function trySettle(id: number, productId: string): Promise<boolean> {
    if (!products.has(productId)) products.set(productId, await deps.chain.getProduct(productId));
    const product = products.get(productId);
    if (!product || product.season_end > nowUnix) return false;
    const indexKey = `${product.region}/${String(product.period)}`;
    if (!finals.has(indexKey)) finals.set(indexKey, await deps.chain.finalized(product.region, product.period));
    if (finals.get(indexKey) === null) return false;

    let tx_hash: string;
    try {
      tx_hash = await deps.chain.settle(id);
    } catch (error) {
      if (!(error instanceof ArchivedError)) return recordSettleError(id, error);
      if (!(await restoreOnce(id))) return false;
      try {
        tx_hash = await deps.chain.settle(id);
      } catch (retryError) {
        return recordSettleError(id, retryError);
      }
    }
    await saveSettlement(deps.db, { policy_id: id, tx_hash, status: "confirmed", error: null });
    settled.push({ policy_id: id, status: "confirmed", tx_hash });
    deps.log.info({ policy_id: id, tx_hash }, "settled policy");
    return true;
  }

  async function readPolicy(id: number): Promise<PolicyView | null | "restore_failed"> {
    try {
      return await deps.chain.getPolicy(id);
    } catch (error) {
      if (!(error instanceof ArchivedError)) throw error;
      if (!(await restoreOnce(id))) return "restore_failed";
      return deps.chain.getPolicy(id);
    }
  }

  async function restoreOnce(id: number): Promise<boolean> {
    try {
      const tx_hash = await deps.chain.restore(id);
      deps.log.info({ policy_id: id, tx_hash }, "restored archived policy");
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await saveSettlement(deps.db, { policy_id: id, tx_hash: null, status: "failed", error: message });
      settled.push({ policy_id: id, status: "failed", error: message });
      deps.log.error({ policy_id: id, err: message }, "restore failed");
      return false;
    }
  }

  async function recordSettleError(id: number, error: unknown): Promise<boolean> {
    if (error instanceof ContractError && error.code === PolicyErrorCode.AlreadySettled) {
      await saveSettlement(deps.db, { policy_id: id, tx_hash: null, status: "confirmed", error: "already settled" });
      return true;
    }
    const message = error instanceof Error ? error.message : String(error);
    await saveSettlement(deps.db, { policy_id: id, tx_hash: null, status: "failed", error: message });
    settled.push({ policy_id: id, status: "failed", error: message });
    deps.log.error({ policy_id: id, err: message }, "settle failed");
    return false;
  }
}
