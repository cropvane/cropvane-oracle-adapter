import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db.js";
import { KEEPER_CURSOR, runKeeperJob } from "../src/jobs/keeper.js";
import { ContractError, PolicyErrorCode } from "../src/stellar/chain.js";
import { getCursor, getSettlement, setCursor } from "../src/store.js";
import { fakeChain } from "./fake-chain.js";
import { TEST_DATABASE_URL, testDb } from "./helpers.js";

const silent = { info: () => undefined, error: () => undefined };
const NOW = new Date("2026-12-02T12:00:00Z");
const NOW_UNIX = NOW.getTime() / 1000;

describe.skipIf(!TEST_DATABASE_URL)("runKeeperJob", () => {
  let db: Db;
  let drop: (() => Promise<void>) | undefined;
  let fake: ReturnType<typeof fakeChain>;

  beforeEach(async () => {
    await drop?.();
    ({ db, drop } = await testDb());
    fake = fakeChain();
    // ENDED: season over, index final. OPEN: season still running. UNFINAL: over, index not final.
    fake.products.set("ENDED", { region: "KE_MACHAK", period: 202501, season_end: NOW_UNIX - 60 });
    fake.products.set("OPEN", { region: "KE_KITUI", period: 202502, season_end: NOW_UNIX + 60 });
    fake.products.set("UNFINAL", { region: "TZ_DODOMA", period: 202501, season_end: NOW_UNIX - 60 });
    fake.finals.set("KE_MACHAK/202501", 2460);
  });
  afterAll(() => drop?.());

  const policies = (...products: [string, boolean?][]) => {
    products.forEach(([product, settled], i) => fake.policies.set(i + 1, { id: i + 1, product, settled: settled ?? false }));
  };
  const run = () => runKeeperJob({ db, chain: fake.chain, now: () => NOW, log: silent });

  it("settles every ended, final policy and moves the cursor past them", async () => {
    policies(["ENDED", true], ["ENDED"], ["ENDED"]);

    expect(await run()).toEqual({
      settled: [
        { policy_id: 2, status: "confirmed", tx_hash: "tx1" },
        { policy_id: 3, status: "confirmed", tx_hash: "tx2" },
      ],
      cursor: 4,
    });
    expect(await getCursor(db, KEEPER_CURSOR, 1)).toBe(4);
    expect(await getSettlement(db, 2)).toEqual({ policy_id: 2, tx_hash: "tx1", status: "confirmed", error: null });
  });

  it("leaves policies whose season is open or whose index is not final", async () => {
    policies(["ENDED"], ["OPEN"], ["UNFINAL"], ["ENDED"]);

    const result = await run();

    expect(fake.settled).toEqual([1, 4]);
    expect(result.cursor).toBe(2); // policy 2 is still open
  });

  it("starts from the stored cursor and reads nothing below it", async () => {
    policies(["ENDED"], ["ENDED"], ["ENDED"]);
    await setCursor(db, KEEPER_CURSOR, 3);

    expect(await run()).toMatchObject({ cursor: 4 });
    expect(fake.settled).toEqual([3]);
  });

  it("counts AlreadySettled as settled", async () => {
    policies(["ENDED"]);
    fake.fail.settle = new Map([[1, new ContractError(PolicyErrorCode.AlreadySettled, "Error(Contract, #10)")]]);

    expect(await run()).toEqual({ settled: [], cursor: 2 });
    expect(await getSettlement(db, 1)).toMatchObject({ status: "confirmed", error: "already settled" });
  });

  it("records a failed settle, keeps the cursor and retries it next run", async () => {
    policies(["ENDED"], ["ENDED"]);
    fake.fail.settle = new Map([[1, new Error("RPC timeout")]]);

    expect(await run()).toEqual({
      settled: [
        { policy_id: 1, status: "failed", error: "RPC timeout" },
        { policy_id: 2, status: "confirmed", tx_hash: "tx1" },
      ],
      cursor: 1,
    });
    fake.fail.settle.clear();
    expect(await run()).toMatchObject({ cursor: 3 });
    expect(await getSettlement(db, 1)).toMatchObject({ status: "confirmed" });
  });

  it("does nothing when there are no policies", async () => {
    expect(await run()).toEqual({ settled: [], cursor: 1 });
  });

  it("restores an archived policy, logs the restore event, and settles it", async () => {
    policies(["ENDED"], ["ENDED"]);
    fake.archived.add(1);
    const events: { fields: object; msg: string }[] = [];
    const log = {
      info: (fields: object, msg: string) => {
        events.push({ fields, msg });
      },
      error: (fields: object, msg: string) => {
        events.push({ fields, msg });
      },
    };

    const result = await runKeeperJob({ db, chain: fake.chain, now: () => NOW, log });

    expect(fake.restored).toEqual([1]);
    expect(fake.settled).toEqual([1, 2]);
    expect(result).toEqual({
      settled: [
        { policy_id: 1, status: "confirmed", tx_hash: "tx2" },
        { policy_id: 2, status: "confirmed", tx_hash: "tx3" },
      ],
      cursor: 3,
    });
    expect(events[0]).toEqual({ fields: { policy_id: 1, tx_hash: "tx1" }, msg: "restored archived policy" });
  });
});

function memoryKeeperDb(): Db {
  const cursors = new Map<string, number>();
  const settlements = new Map<number, { policy_id: number; tx_hash: string | null; status: string; error: string | null }>();
  const query = (sql: string, params: unknown[] = []) => {
    if (sql.startsWith("SELECT value FROM cursor")) {
      const value = cursors.get(String(params[0]));
      return Promise.resolve({ rows: value === undefined ? [] : [{ value }] });
    }
    if (sql.startsWith("INSERT INTO cursor")) {
      cursors.set(String(params[0]), Number(params[1]));
      return Promise.resolve({ rows: [] });
    }
    if (sql.startsWith("INSERT INTO settlements")) {
      const policy_id = Number(params[0]);
      const tx_hash = typeof params[1] === "string" ? params[1] : null;
      settlements.set(policy_id, {
        policy_id,
        tx_hash,
        status: String(params[2]),
        error: typeof params[3] === "string" ? params[3] : null,
      });
      return Promise.resolve({ rows: [] });
    }
    if (sql.startsWith("SELECT policy_id")) {
      const row = settlements.get(Number(params[0]));
      return Promise.resolve({ rows: row ? [row] : [] });
    }
    throw new Error(`unexpected query in memoryKeeperDb: ${sql}`);
  };
  return { query } as unknown as Db;
}

describe("runKeeperJob archived policy restoration", () => {
  let db: Db;
  let fake: ReturnType<typeof fakeChain>;

  beforeEach(() => {
    db = memoryKeeperDb();
    fake = fakeChain();
    fake.products.set("ENDED", { region: "KE_MACHAK", period: 202501, season_end: NOW_UNIX - 60 });
    fake.finals.set("KE_MACHAK/202501", 2460);
  });

  it("restores an archived policy, logs a restore event, and then settles it", async () => {
    fake.policies.set(1, { id: 1, product: "ENDED", settled: false });
    fake.policies.set(2, { id: 2, product: "ENDED", settled: false });
    fake.archived.add(1);
    const infoLogs: { fields: object; msg: string }[] = [];
    const errorLogs: { fields: object; msg: string }[] = [];

    const result = await runKeeperJob({
      db,
      chain: fake.chain,
      now: () => NOW,
      log: {
        info: (fields, msg) => {
          infoLogs.push({ fields, msg });
        },
        error: (fields, msg) => {
          errorLogs.push({ fields, msg });
        },
      },
    });

    expect(fake.restored).toEqual([1]);
    expect(fake.settled).toEqual([1, 2]);
    expect(result).toEqual({
      settled: [
        { policy_id: 1, status: "confirmed", tx_hash: "tx2" },
        { policy_id: 2, status: "confirmed", tx_hash: "tx3" },
      ],
      cursor: 3,
    });
    expect(infoLogs).toEqual([
      { fields: { policy_id: 1, tx_hash: "tx1" }, msg: "restored archived policy" },
      { fields: { policy_id: 1, tx_hash: "tx2" }, msg: "settled policy" },
      { fields: { policy_id: 2, tx_hash: "tx3" }, msg: "settled policy" },
    ]);
    expect(errorLogs).toEqual([]);
    expect(await getSettlement(db, 1)).toEqual({
      policy_id: 1,
      tx_hash: "tx2",
      status: "confirmed",
      error: null,
    });
  });

  it("logs a restore failure, holds the cursor, and moves on to settle the next policy", async () => {
    fake.policies.set(1, { id: 1, product: "ENDED", settled: false });
    fake.policies.set(2, { id: 2, product: "ENDED", settled: false });
    fake.archived.add(1);
    fake.fail.restore = new Map([[1, new Error("restore fee insufficient")]]);
    const errorLogs: { fields: object; msg: string }[] = [];

    const result = await runKeeperJob({
      db,
      chain: fake.chain,
      now: () => NOW,
      log: {
        info: () => undefined,
        error: (fields, msg) => {
          errorLogs.push({ fields, msg });
        },
      },
    });

    expect(fake.restored).toEqual([]);
    expect(fake.settled).toEqual([2]);
    expect(result).toEqual({
      settled: [
        { policy_id: 1, status: "failed", error: "restore fee insufficient" },
        { policy_id: 2, status: "confirmed", tx_hash: "tx1" },
      ],
      cursor: 1,
    });
    expect(errorLogs).toEqual([
      { fields: { policy_id: 1, err: "restore fee insufficient" }, msg: "restore failed" },
    ]);
    expect(await getSettlement(db, 1)).toEqual({
      policy_id: 1,
      tx_hash: null,
      status: "failed",
      error: "restore fee insufficient",
    });
    expect(await getCursor(db, KEEPER_CURSOR, 1)).toBe(1);
  });
});
