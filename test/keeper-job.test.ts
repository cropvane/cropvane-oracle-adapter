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
});
