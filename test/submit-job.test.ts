import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db.js";
import { divergencePct, runSubmitJob } from "../src/jobs/submit.js";
import { seasonDays, type RegionsFile } from "../src/regions.js";
import { ContractError, IndexErrorCode } from "../src/stellar/chain.js";
import { getSubmission, upsertDaily } from "../src/store.js";
import { fakeChain } from "./fake-chain.js";
import { TEST_DATABASE_URL, testDb } from "./helpers.js";

const regions: RegionsFile = {
  regions: [{ id: "KE_MACHAK", name: "Machakos, Kenya", lat: -1.52, lon: 37.26 }],
  seasons: [{ region: "KE_MACHAK", period: 202501, start: "2025-03-01", end: "2025-03-10" }],
};
const season = regions.seasons[0] ?? expect.unreachable();
const silent = { info: () => undefined, error: () => undefined };
const AFTER = "2025-03-11T09:00:00Z";
const AFTER_UNIX = Date.parse(AFTER) / 1000 - 60; // observed_at is back-dated a minute

describe.skipIf(!TEST_DATABASE_URL)("runSubmitJob", () => {
  let db: Db;
  let drop: (() => Promise<void>) | undefined;
  let fake: ReturnType<typeof fakeChain>;

  beforeEach(async () => {
    await drop?.();
    ({ db, drop } = await testDb());
    fake = fakeChain();
  });
  afterAll(() => drop?.());

  const storeAllDays = (value = 7) =>
    upsertDaily(db, "KE_MACHAK", "open-meteo", seasonDays(season).map((date) => ({ date, rainfall_mm_x10: value })));
  const run = (now: string) =>
    runSubmitJob({ db, regions, source: "open-meteo", chain: fake.chain, now: () => new Date(now), log: silent });

  it("submits the season total once the season has ended", async () => {
    await storeAllDays();

    expect(await run(AFTER)).toEqual([
      { region: "KE_MACHAK", period: 202501, status: "confirmed", rainfall_mm_x10: 70, observed_at: AFTER_UNIX, tx_hash: "tx1" },
    ]);
    expect(fake.submitted).toEqual([{ region: "KE_MACHAK", period: 202501, rainfall_mm_x10: 70, observed_at: AFTER_UNIX }]);
    expect(await getSubmission(db, "KE_MACHAK", 202501)).toMatchObject({ status: "confirmed", tx_hash: "tx1" });
  });

  it("waits until the day after the season's last day", async () => {
    await storeAllDays();
    expect(await run("2025-03-10T23:59:00Z")).toEqual([]);
  });

  it("never submits a season with a missing day", async () => {
    await storeAllDays();
    await db.query("DELETE FROM rainfall_daily WHERE date = '2025-03-05'");

    expect(await run(AFTER)).toEqual([]);
    expect(fake.submitted).toEqual([]);
    expect(await getSubmission(db, "KE_MACHAK", 202501)).toBeNull();
  });

  it("does not submit again after a confirmed submission", async () => {
    await storeAllDays();
    await run(AFTER);
    expect(await run("2025-03-12T09:00:00Z")).toEqual([]);
    expect(fake.submitted).toHaveLength(1);
  });

  it.each([
    [IndexErrorCode.DuplicateReading, "already submitted (DuplicateReading)"],
    [IndexErrorCode.AlreadyFinalized, "index already final (AlreadyFinalized)"],
  ])("records contract error %i as already on-chain", async (code, note) => {
    await storeAllDays();
    fake.fail.submit = new ContractError(code, `Error(Contract, #${String(code)})`);

    expect(await run(AFTER)).toMatchObject([{ status: "confirmed", error: note }]);
    expect(await getSubmission(db, "KE_MACHAK", 202501)).toMatchObject({ status: "confirmed", tx_hash: null, error: note });
  });

  it("marks other failures failed and retries them on the next run", async () => {
    await storeAllDays();
    fake.fail.submit = new Error("RPC timeout");

    expect(await run(AFTER)).toMatchObject([{ status: "failed", error: "RPC timeout" }]);
    expect(await getSubmission(db, "KE_MACHAK", 202501)).toMatchObject({ status: "failed" });

    delete fake.fail.submit;
    expect(await run("2025-03-11T10:00:00Z")).toMatchObject([{ status: "confirmed", tx_hash: "tx1" }]);
  });
});

describe("runSubmitJob oracle divergence detection (unit)", () => {
  function memorySubmitDb() {
    const saved: { status: string; error: string | null }[] = [];
    const days = seasonDays(season).map((date) => ({ date, rainfall_mm_x10: 10 }));
    const db = {
      query: (sql: string, params: unknown[] = []) => {
        if (sql.includes("FROM submissions")) return Promise.resolve({ rows: [] });
        if (sql.includes("FROM rainfall_daily")) return Promise.resolve({ rows: days });
        if (sql.includes("INTO submissions")) {
          saved.push({ status: String(params[5]), error: (params[6] as string | null) ?? null });
          return Promise.resolve({ rows: [] });
        }
        return Promise.resolve({ rows: [] });
      },
    } as unknown as Db;
    return { db, saved };
  }

  it("warns once with both values and records note when another oracle diverges by 40%, and does not warn at 10%", async () => {
    const { db, saved } = memorySubmitDb();
    const fake = fakeChain();
    // Season total = 10 days * 10 = 100
    fake.readingsMap.set("KE_MACHAK/202501", [
      { oracle: "GORACLE", rainfall_mm_x10: 100, observed_at: AFTER_UNIX },
      { oracle: "GOTHER_CLOSE", rainfall_mm_x10: 110, observed_at: AFTER_UNIX }, // 10% away -> no warn
      { oracle: "GOTHER_FAR", rainfall_mm_x10: 140, observed_at: AFTER_UNIX }, // 40% away -> warn!
    ]);

    const warns: { obj: object; msg: string }[] = [];
    const log = {
      info: () => undefined,
      warn: (obj: object, msg: string) => { warns.push({ obj, msg }); },
      error: () => undefined,
    };

    const results = await runSubmitJob({
      db,
      regions,
      source: "open-meteo",
      chain: fake.chain,
      now: () => new Date(AFTER),
      log,
      divergenceWarnPct: 25,
    });

    expect(warns).toHaveLength(1);
    expect(warns[0]).toMatchObject({
      msg: "other oracle reading diverges",
      obj: {
        other_oracle: "GOTHER_FAR",
        ours_mm_x10: 100,
        theirs_mm_x10: 140,
        divergence_pct: 40,
      },
    });
    expect(results[0]?.error).toContain("divergence 40% vs GOTHER_FAR");
    expect(saved.at(-1)?.error).toContain("ours=100, theirs=140");
  });

  it("respects a custom lower threshold", async () => {
    const { db } = memorySubmitDb();
    const fake = fakeChain();
    fake.readingsMap.set("KE_MACHAK/202501", [
      { oracle: "GOTHER_CLOSE", rainfall_mm_x10: 110, observed_at: AFTER_UNIX }, // 10% away
    ]);
    const warns: object[] = [];
    const log = {
      info: () => undefined,
      warn: (obj: object) => { warns.push(obj); },
      error: () => undefined,
    };

    await runSubmitJob({
      db,
      regions,
      source: "open-meteo",
      chain: fake.chain,
      now: () => new Date(AFTER),
      log,
      divergenceWarnPct: 5,
    });
    expect(warns).toHaveLength(1);
    expect(divergencePct(100, 140)).toBe(40);
    expect(divergencePct(100, 110)).toBe(10);
  });
});
