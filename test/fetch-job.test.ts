import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db.js";
import { runFetchJob } from "../src/jobs/fetch.js";
import type { RegionsFile } from "../src/regions.js";
import type { Fetch } from "../src/sources.js";
import { saveSubmission, seasonReadings, upsertDaily } from "../src/store.js";
import { TEST_DATABASE_URL, testDb } from "./helpers.js";

/** Open-Meteo's recorded Machakos season, served for whatever range is asked. */
const recorded = JSON.parse(
  readFileSync("test/fixtures/open-meteo-ke-machak-2025-mam.json", "utf8"),
) as { daily: { time: string[]; precipitation_sum: (number | null)[] } };

function openMeteoFake(failFor: string[] = []): Fetch & { calls: URL[] } {
  const calls: URL[] = [];
  const fn = (url: string) => {
    const u = new URL(url);
    calls.push(u);
    if (failFor.includes(u.searchParams.get("latitude") ?? "")) {
      return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) });
    }
    const start = u.searchParams.get("start_date") ?? "";
    const end = u.searchParams.get("end_date") ?? "";
    const keep = recorded.daily.time.map((d, i) => [d, i] as const).filter(([d]) => d >= start && d <= end);
    const body = {
      daily: {
        time: keep.map(([d]) => d),
        precipitation_sum: keep.map(([, i]) => recorded.daily.precipitation_sum[i] ?? null),
      },
    };
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
  };
  return Object.assign(fn, { calls });
}

const regions: RegionsFile = {
  regions: [
    { id: "KE_MACHAK", name: "Machakos, Kenya", lat: -1.52, lon: 37.26 },
    { id: "KE_KITUI", name: "Kitui, Kenya", lat: -1.37, lon: 38.01 },
  ],
  seasons: [
    { region: "KE_MACHAK", period: 202501, start: "2025-03-01", end: "2025-05-31" },
    { region: "KE_KITUI", period: 202501, start: "2025-03-01", end: "2025-05-31" },
  ],
};
const machakos = regions.seasons[0] ?? expect.unreachable();
const silent = { info: () => undefined, error: () => undefined };

describe.skipIf(!TEST_DATABASE_URL)("runFetchJob", () => {
  let db: Db;
  let drop: (() => Promise<void>) | undefined;

  beforeEach(async () => {
    await drop?.();
    ({ db, drop } = await testDb());
  });
  afterAll(() => drop?.());

  const run = (now: string, fetchImpl: Fetch, file = regions) =>
    runFetchJob({ db, regions: file, source: "open-meteo", now: () => new Date(now), fetchImpl, log: silent });

  it("stores a whole ended season, which then sums to the recorded total", async () => {
    const results = await run("2025-06-10T08:00:00Z", openMeteoFake());

    expect(results).toEqual([
      { region: "KE_MACHAK", period: 202501, days: 92 },
      { region: "KE_KITUI", period: 202501, days: 92 },
    ]);
    const readings = await seasonReadings(db, machakos, "open-meteo");
    expect(readings.complete).toBe(true);
    expect(readings.total_mm_x10).toBe(2882);
  });

  it("fetches only up to yesterday while a season is running", async () => {
    const fetchImpl = openMeteoFake();
    await run("2025-03-11T08:00:00Z", fetchImpl);

    expect(fetchImpl.calls[0]?.searchParams.get("end_date")).toBe("2025-03-10");
    const readings = await seasonReadings(db, machakos, "open-meteo");
    expect(readings.days.filter((day) => day.rainfall_mm_x10 !== null)).toHaveLength(10);
    expect(readings.complete).toBe(false);
    expect(readings.total_mm_x10).toBeNull();
  });

  it("skips seasons not started yet and seasons already confirmed on-chain", async () => {
    await saveSubmission(db, {
      region: "KE_KITUI",
      period: 202501,
      rainfall_mm_x10: 1,
      observed_at: 1,
      tx_hash: "abc",
      status: "confirmed",
      error: null,
    });
    const fetchImpl = openMeteoFake();

    expect(await run("2025-03-01T08:00:00Z", fetchImpl)).toEqual([]);
    expect(await run("2025-06-10T08:00:00Z", fetchImpl)).toEqual([
      { region: "KE_MACHAK", period: 202501, days: 92 },
    ]);
  });

  it("never lets a later missing day erase a stored value", async () => {
    await upsertDaily(db, "KE_MACHAK", "open-meteo", [{ date: "2025-03-04", rainfall_mm_x10: 2 }]);
    await upsertDaily(db, "KE_MACHAK", "open-meteo", [{ date: "2025-03-04", rainfall_mm_x10: null }]);
    await upsertDaily(db, "KE_MACHAK", "open-meteo", [{ date: "2025-03-05", rainfall_mm_x10: null }]);

    const readings = await seasonReadings(db, machakos, "open-meteo");
    expect(readings.days.slice(3, 5)).toEqual([
      { date: "2025-03-04", rainfall_mm_x10: 2 },
      { date: "2025-03-05", rainfall_mm_x10: null },
    ]);
  });

  it("keeps going when one region's source fails", async () => {
    const results = await run("2025-06-10T08:00:00Z", openMeteoFake(["-1.52"]));

    expect(results).toEqual([
      { region: "KE_MACHAK", period: 202501, days: 0, error: "open-meteo: HTTP 500" },
      { region: "KE_KITUI", period: 202501, days: 92 },
    ]);
  });
});
