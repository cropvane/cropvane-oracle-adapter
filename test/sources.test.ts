import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  type Fetch,
  type RetryLog,
  SourceError,
  fetchDailyRainfall,
  fetchNasaPower,
  fetchOpenMeteo,
  parseRetryAfterMs,
  toMmX10,
  withRetry,
} from "../src/sources.js";

const fastRetry = { sleep: () => Promise.resolve(), log: () => undefined };

const machakos = { id: "KE_MACHAK", name: "Machakos, Kenya", lat: -1.52, lon: 37.26 };

/** Responses recorded from the real APIs for Machakos, 1 March to 31 May 2025. */
const recorded = (name: string): unknown =>
  JSON.parse(readFileSync(`test/fixtures/${name}`, "utf8"));
const openMeteo = recorded("open-meteo-ke-machak-2025-mam.json");
const nasaPower = recorded("nasa-power-ke-machak-2025-mam.json");

/** A fetch that records the URLs it was asked for and answers with `body`. */
function fakeFetch(body: unknown, status = 200): Fetch & { urls: string[] } {
  const urls: string[] = [];
  const fn = (url: string) => {
    urls.push(url);
    return Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
  };
  return Object.assign(fn, { urls });
}

const total = (days: { rainfall_mm_x10: number | null }[]) =>
  days.reduce((sum, day) => sum + (day.rainfall_mm_x10 ?? 0), 0);

describe("toMmX10", () => {
  it("converts millimetres to rounded tenths", () => {
    expect(toMmX10(0)).toBe(0);
    expect(toMmX10(12.34)).toBe(123);
    expect(toMmX10(0.05)).toBe(1);
    expect(toMmX10(288.2)).toBe(2882);
  });
});

describe("fetchOpenMeteo", () => {
  it("asks for daily precipitation over the season in UTC", async () => {
    const fetchImpl = fakeFetch(openMeteo);
    await fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", fetchImpl);

    const url = new URL(fetchImpl.urls[0] ?? "");
    expect(url.origin + url.pathname).toBe("https://archive-api.open-meteo.com/v1/archive");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      latitude: "-1.52",
      longitude: "37.26",
      start_date: "2025-03-01",
      end_date: "2025-05-31",
      daily: "precipitation_sum",
      timezone: "UTC",
    });
  });

  it("returns every day of the recorded season in tenths of a mm", async () => {
    const days = await fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", fakeFetch(openMeteo));

    expect(days).toHaveLength(92);
    expect(days[0]).toEqual({ date: "2025-03-01", rainfall_mm_x10: 0 });
    expect(days[3]).toEqual({ date: "2025-03-04", rainfall_mm_x10: 2 });
    expect(days.at(-1)?.date).toBe("2025-05-31");
    // 288.2 mm over the season: below a 300 mm drought trigger.
    expect(total(days)).toBe(2882);
  });

  it("keeps a missing day as null", async () => {
    const days = await fetchOpenMeteo(
      machakos,
      "2025-03-01",
      "2025-03-02",
      fakeFetch({ daily: { time: ["2025-03-01", "2025-03-02"], precipitation_sum: [1.5, null] } }),
    );
    expect(days).toEqual([
      { date: "2025-03-01", rainfall_mm_x10: 15 },
      { date: "2025-03-02", rainfall_mm_x10: null },
    ]);
  });

  it("rejects an HTTP error and an unexpected body", async () => {
    await expect(
      fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", fakeFetch({}, 503), fastRetry),
    ).rejects.toThrow(new SourceError("open-meteo", "HTTP 503"));
    await expect(
      fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", fakeFetch({ daily: {} }), fastRetry),
    ).rejects.toThrow(SourceError);
    await expect(
      fetchOpenMeteo(
        machakos,
        "2025-03-01",
        "2025-03-02",
        fakeFetch({ daily: { time: ["2025-03-01", "2025-03-02"], precipitation_sum: [1] } }),
      ),
    ).rejects.toThrow("dates and values differ in length");
  });
});

describe("fetchNasaPower", () => {
  it("asks for corrected precipitation over the season", async () => {
    const fetchImpl = fakeFetch(nasaPower);
    await fetchNasaPower(machakos, "2025-03-01", "2025-05-31", fetchImpl);

    const url = new URL(fetchImpl.urls[0] ?? "");
    expect(url.origin + url.pathname).toBe("https://power.larc.nasa.gov/api/temporal/daily/point");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      parameters: "PRECTOTCORR",
      community: "AG",
      latitude: "-1.52",
      longitude: "37.26",
      start: "20250301",
      end: "20250531",
      format: "JSON",
    });
  });

  it("returns every day of the recorded season in tenths of a mm", async () => {
    const days = await fetchNasaPower(machakos, "2025-03-01", "2025-05-31", fakeFetch(nasaPower));

    expect(days).toHaveLength(92);
    expect(days[0]).toEqual({ date: "2025-03-01", rainfall_mm_x10: 1 });
    expect(days.at(-1)?.date).toBe("2025-05-31");
    // About 245.7 mm: the two sources differ, which is why the index takes a median.
    expect(total(days)).toBe(2460);
  });

  it("maps the fill value to a missing day and sorts by date", async () => {
    const body = {
      header: { fill_value: -999 },
      properties: { parameter: { PRECTOTCORR: { "20250302": -999, "20250301": 2.26 } } },
    };
    const days = await fetchNasaPower(machakos, "2025-03-01", "2025-03-02", fakeFetch(body));
    expect(days).toEqual([
      { date: "2025-03-01", rainfall_mm_x10: 23 },
      { date: "2025-03-02", rainfall_mm_x10: null },
    ]);
  });

  it("rejects an HTTP error and an unexpected body", async () => {
    await expect(
      fetchNasaPower(machakos, "2025-03-01", "2025-05-31", fakeFetch({}, 429), fastRetry),
    ).rejects.toThrow(new SourceError("nasa-power", "HTTP 429"));
    await expect(
      fetchNasaPower(machakos, "2025-03-01", "2025-05-31", fakeFetch({ properties: {} }), fastRetry),
    ).rejects.toThrow(SourceError);
  });
});

describe("fetchDailyRainfall", () => {
  it("dispatches on the configured source", async () => {
    const om = await fetchDailyRainfall("open-meteo", machakos, "2025-03-01", "2025-05-31", fakeFetch(openMeteo));
    const np = await fetchDailyRainfall("nasa-power", machakos, "2025-03-01", "2025-05-31", fakeFetch(nasaPower));
    expect(total(om)).toBe(2882);
    expect(total(np)).toBe(2460);
  });
});

type Step =
  | { status: number; body?: unknown; retryAfter?: string }
  | { error: Error };

function scriptedFetch(steps: Step[]): Fetch & { urls: string[] } {
  const urls: string[] = [];
  const fn: Fetch = (url) => {
    const step = steps[Math.min(urls.length, steps.length - 1)];
    urls.push(url);
    if (!step || "error" in step) {
      return Promise.reject(step ? step.error : new Error("no step"));
    }
    const headers = {
      get: (name: string) =>
        name.toLowerCase() === "retry-after" ? (step.retryAfter ?? null) : null,
    };
    return Promise.resolve({
      ok: step.status < 400,
      status: step.status,
      headers,
      json: () => Promise.resolve(step.body ?? {}),
    });
  };
  return Object.assign(fn, { urls });
}

function retryHarness() {
  const sleeps: number[] = [];
  const logs: { entry: Parameters<RetryLog>[0]; msg: string }[] = [];
  return {
    sleeps,
    logs,
    sleep: (ms: number) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    log: ((entry, msg) => {
      logs.push({ entry, msg });
    }) satisfies RetryLog,
  };
}

describe("retry with backoff", () => {
  it("returns data when a source fails twice with 503 then succeeds", async () => {
    const omFetch = scriptedFetch([{ status: 503 }, { status: 503 }, { status: 200, body: openMeteo }]);
    const h1 = retryHarness();
    const omDays = await fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", omFetch, {
      sleep: h1.sleep,
      log: h1.log,
      baseDelayMs: 200,
      random: () => 1,
    });
    expect(omFetch.urls).toHaveLength(3);
    expect(total(omDays)).toBe(2882);
    expect(h1.sleeps).toEqual([200, 400]);
    expect(h1.logs).toEqual([]);

    const npFetch = scriptedFetch([{ status: 503 }, { status: 503 }, { status: 200, body: nasaPower }]);
    const h2 = retryHarness();
    const npDays = await fetchNasaPower(machakos, "2025-03-01", "2025-05-31", npFetch, {
      sleep: h2.sleep,
      log: h2.log,
      baseDelayMs: 200,
      random: () => 0,
    });
    expect(npFetch.urls).toHaveLength(3);
    expect(total(npDays)).toBe(2460);
    expect(h2.sleeps).toEqual([100, 200]);
    expect(h2.logs).toEqual([]);
  });

  it("fails at once on HTTP 400 and other non-429 4xx statuses without retrying", async () => {
    for (const status of [400, 403, 404]) {
      const f = scriptedFetch([{ status }, { status: 200, body: openMeteo }]);
      const h = retryHarness();
      await expect(
        fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", f, { sleep: h.sleep, log: h.log }),
      ).rejects.toThrow(new SourceError("open-meteo", `HTTP ${String(status)}`));
      expect(f.urls).toHaveLength(1);
      expect(h.sleeps).toEqual([]);
      expect(h.logs).toHaveLength(1);
      expect(h.logs[0]?.entry.attempts).toBe(1);
    }
  });

  it("retries timeouts and network errors, then rethrows the original error and logs once", async () => {
    const netErr = new TypeError("fetch failed");
    const f1 = scriptedFetch([{ error: netErr }, { error: netErr }, { error: netErr }, { error: netErr }]);
    const h1 = retryHarness();
    let caught: unknown;
    try {
      await fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", f1, {
        sleep: h1.sleep,
        log: h1.log,
        baseDelayMs: 100,
        maxDelayMs: 300,
        random: () => 1,
      });
    } catch (error: unknown) {
      caught = error;
    }
    expect(caught).toBe(netErr);
    expect(f1.urls).toHaveLength(4);
    expect(h1.sleeps).toEqual([100, 200, 300]);
    expect(h1.logs).toEqual([
      {
        entry: { source: "open-meteo", attempts: 4, err: "fetch failed" },
        msg: "weather source request failed",
      },
    ]);

    const timeoutErr = new DOMException("The operation timed out", "TimeoutError");
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const f2 = scriptedFetch([{ error: timeoutErr }, { status: 200, body: nasaPower }]);
      const days = await fetchDailyRainfall("nasa-power", machakos, "2025-03-01", "2025-05-31", f2, {
        sleep: () => Promise.resolve(),
      });
      expect(total(days)).toBe(2460);
      expect(spy).not.toHaveBeenCalled();

      const f3 = scriptedFetch([{ error: timeoutErr }]);
      await expect(
        fetchNasaPower(machakos, "2025-03-01", "2025-05-31", f3, {
          sleep: () => Promise.resolve(),
          maxAttempts: 3,
        }),
      ).rejects.toBe(timeoutErr);
      expect(f3.urls).toHaveLength(3);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("honours Retry-After in seconds and HTTP-date format on 429 and 503", async () => {
    const fixedNow = Date.parse("2026-12-24T12:00:00Z");
    expect(parseRetryAfterMs("3", fixedNow)).toBe(3000);
    expect(parseRetryAfterMs("Wed, 24 Dec 2026 12:00:05 GMT", fixedNow)).toBe(5000);
    expect(parseRetryAfterMs("not-a-date", fixedNow)).toBeNull();

    const f = scriptedFetch([
      { status: 429, retryAfter: "4" },
      { status: 503, retryAfter: "Wed, 24 Dec 2026 12:00:07 GMT" },
      { status: 200, body: openMeteo },
    ]);
    const h = retryHarness();
    const days = await fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", f, {
      sleep: h.sleep,
      log: h.log,
      now: () => fixedNow,
    });
    expect(total(days)).toBe(2882);
    expect(h.sleeps).toEqual([4000, 7000]);
    expect(await withRetry("open-meteo", () => Promise.resolve("ok"), fastRetry)).toBe("ok");
  });
});
