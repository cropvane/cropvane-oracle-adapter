import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import type { Db } from "../src/db.js";
import { seasonDays, type RegionsFile } from "../src/regions.js";
import { RATE_LIMIT_PER_MINUTE, buildServer } from "../src/server.js";
import { saveSubmission, upsertDaily } from "../src/store.js";
import { TEST_DATABASE_URL, testDb, validEnv } from "./helpers.js";

const config = loadConfig(validEnv());
const regions: RegionsFile = {
  regions: [
    { id: "KE_MACHAK", name: "Machakos, Kenya", lat: -1.52, lon: 37.26 },
    { id: "KE_KITUI", name: "Kitui, Kenya", lat: -1.37, lon: 38.01 },
  ],
  seasons: [
    { region: "KE_MACHAK", period: 202501, start: "2025-03-01", end: "2025-03-03" },
    { region: "KE_KITUI", period: 202501, start: "2025-03-01", end: "2025-03-03" },
  ],
};
const machakos = regions.seasons[0] ?? expect.unreachable();

describe.skipIf(!TEST_DATABASE_URL)("data routes", () => {
  let db: Db;
  let drop: (() => Promise<void>) | undefined;
  let app: FastifyInstance;

  beforeEach(async () => {
    await drop?.();
    ({ db, drop } = await testDb());
    app = buildServer(config, { logger: false, routes: { db, regions, source: "open-meteo" } });
  });
  afterEach(() => app.close());
  afterAll(() => drop?.());

  const get = async (url: string) => {
    const response = await app.inject({ method: "GET", url });
    return { status: response.statusCode, body: response.json<Record<string, unknown>>(), headers: response.headers };
  };
  const submission = (region: string, period: number, status: "pending" | "confirmed" | "failed" = "confirmed") =>
    saveSubmission(db, { region, period, rainfall_mm_x10: 70, observed_at: 1741600000, tx_hash: status === "confirmed" ? "abc" : null, status, error: null });

  it("GET /regions returns the configured file", async () => {
    expect(await get("/regions")).toMatchObject({ status: 200, body: regions });
  });

  it("GET /readings shows missing days and no total until the season is complete", async () => {
    await upsertDaily(db, "KE_MACHAK", "open-meteo", [{ date: "2025-03-01", rainfall_mm_x10: 12 }]);

    expect((await get("/readings/KE_MACHAK/202501")).body).toEqual({
      region: "KE_MACHAK",
      period: 202501,
      source: "open-meteo",
      days: [
        { date: "2025-03-01", rainfall_mm_x10: 12 },
        { date: "2025-03-02", rainfall_mm_x10: null },
        { date: "2025-03-03", rainfall_mm_x10: null },
      ],
      complete: false,
      total_mm_x10: null,
      submission: null,
    });
  });

  it("GET /readings shows the total and the submission behind it", async () => {
    await upsertDaily(db, "KE_MACHAK", "open-meteo", seasonDays(machakos).map((date) => ({ date, rainfall_mm_x10: 5 })));
    await submission("KE_MACHAK", 202501);

    expect((await get("/readings/KE_MACHAK/202501")).body).toMatchObject({
      complete: true,
      total_mm_x10: 15,
      submission: { tx_hash: "abc", observed_at: 1741600000, status: "confirmed" },
    });
  });

  it("GET /readings answers NOT_FOUND for an unknown season and INVALID_PARAMS for a bad period", async () => {
    expect(await get("/readings/KE_MACHAK/202502")).toMatchObject({ status: 404, body: { error: { code: "NOT_FOUND" } } });
    expect(await get("/readings/KE_MACHAK/abc")).toMatchObject({ status: 400, body: { error: { code: "INVALID_PARAMS" } } });
  });

  it("GET /submissions pages newest first and filters by status", async () => {
    await submission("KE_MACHAK", 202501);
    await submission("KE_KITUI", 202501, "failed");
    await submission("KE_MACHAK", 202502);

    const first = await get("/submissions?limit=2");
    expect(first.status).toBe(200);
    const items = first.body.items as { region: string; period: number }[];
    expect(items.map((s) => `${s.region}/${String(s.period)}`)).toEqual(["KE_MACHAK/202502", "KE_KITUI/202501"]);

    const second = await get(`/submissions?limit=2&cursor=${String(first.body.next_cursor)}`);
    expect(second.body).toMatchObject({ items: [{ region: "KE_MACHAK", period: 202501 }], next_cursor: null });

    const failed = await get("/submissions?status=failed");
    expect(failed.body).toMatchObject({ items: [{ region: "KE_KITUI", status: "failed", tx_hash: null }], next_cursor: null });
  });

  it("GET /submissions rejects a limit over 100 and a forged cursor", async () => {
    expect(await get("/submissions?limit=101")).toMatchObject({ status: 400, body: { error: { code: "INVALID_PARAMS" } } });
    expect(await get("/submissions?cursor=bm90LWEtY3Vyc29y")).toMatchObject({ status: 400, body: { error: { code: "INVALID_PARAMS" } } });
  });

  it("limits each client to the per-minute budget, but never /health", async () => {
    for (let i = 0; i < RATE_LIMIT_PER_MINUTE; i++) await app.inject({ method: "GET", url: "/regions" });

    expect(await get("/regions")).toEqual(
      expect.objectContaining({ status: 429, body: { error: { code: "RATE_LIMITED", message: "Too many requests" } } }),
    );
    expect((await get("/health")).status).toBe(200);
  });
});
