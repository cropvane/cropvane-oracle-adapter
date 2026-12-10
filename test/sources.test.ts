import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  type Fetch,
  SourceError,
  fetchDailyRainfall,
  fetchNasaPower,
  fetchOpenMeteo,
  parseRetryAfterMs,
  toMmX10,
} from "../src/sources.js";

const machakos = { id: "KE_MACHAK", name: "Machakos, Kenya", lat: -1.52, lon: 37.26 };

/** Responses recorded from the real APIs for Machakos, 1 March to 31 May 2025. */
const recorded = (name: string): unknown =>
  JSON.parse(readFileSync(`test/fixtures/${name}`, "utf8"));
const openMeteo = recorded("open-meteo-ke-machak-2025-mam.json");
const nasaPower = recorded("nasa-power-ke-machak-2025-mam.json");

const noopSleep = async () => Promise.resolve();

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
      fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", fakeFetch({}, 503), { sleep: noopSleep }),
    ).rejects.toThrow(new SourceError("open-meteo", "HTTP 503"));
    await expect(
      fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", fakeFetch({ daily: {} })),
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
      fetchNasaPower(machakos, "2025-03-01", "2025-05-31", fakeFetch({}, 429), { sleep: noopSleep }),
    ).rejects.toThrow(new SourceError("nasa-power", "HTTP 429"));
    await expect(
      fetchNasaPower(machakos, "2025-03-01", "2025-05-31", fakeFetch({ properties: {} })),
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

describe("retry with backoff", () => {
  it("retries twice on 503 then succeeds and returns recorded data", async () => {
    let calls = 0;
    const delays: number[] = [];
    const fetchImpl: Fetch = () => {
      calls++;
      if (calls <= 2) {
        return Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({}) });
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(openMeteo) });
    };

    const days = await fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", fetchImpl, {
      sleep: (ms) => {
        delays.push(ms);
        return Promise.resolve();
      },
      random: () => 1,
    });

    expect(calls).toBe(3);
    expect(delays).toEqual([500, 1000]);
    expect(total(days)).toBe(2882);
  });

  it("fails immediately on HTTP 400 without retrying", async () => {
    let calls = 0;
    const sleep = vi.fn(noopSleep);
    const log = { error: vi.fn() };
    const fetchImpl: Fetch = () => {
      calls++;
      return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({}) });
    };

    await expect(
      fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", fetchImpl, { sleep, log }),
    ).rejects.toThrow(new SourceError("open-meteo", "HTTP 400"));

    expect(calls).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  it("retries timeouts and network errors on NASA POWER and throws original error after final attempt", async () => {
    let calls = 0;
    const delays: number[] = [];
    const log = { error: vi.fn() };
    const timeoutErr = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    const fetchImpl: Fetch = () => {
      calls++;
      return Promise.reject(timeoutErr);
    };

    await expect(
      fetchNasaPower(machakos, "2025-03-01", "2025-05-31", fetchImpl, {
        maxAttempts: 4,
        sleep: (ms) => {
          delays.push(ms);
          return Promise.resolve();
        },
        random: () => 0,
        log,
      }),
    ).rejects.toBe(timeoutErr);

    expect(calls).toBe(4);
    expect(delays).toEqual([250, 500, 1000]);
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  it("honours Retry-After header on 429 responses", async () => {
    let calls = 0;
    const delays: number[] = [];
    const fetchImpl: Fetch = () => {
      calls++;
      if (calls === 1) {
        return Promise.resolve({
          ok: false,
          status: 429,
          headers: new Headers({ "retry-after": "3" }),
          json: () => Promise.resolve({}),
        });
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(nasaPower) });
    };

    const days = await fetchNasaPower(machakos, "2025-03-01", "2025-05-31", fetchImpl, {
      sleep: (ms) => {
        delays.push(ms);
        return Promise.resolve();
      },
    });

    expect(calls).toBe(2);
    expect(delays).toEqual([3000]);
    expect(total(days)).toBe(2460);
  });

  it("parses Retry-After as seconds or HTTP-date", () => {
    expect(parseRetryAfterMs("5")).toBe(5000);
    expect(parseRetryAfterMs("Wed, 21 Oct 2015 07:28:10 GMT", Date.parse("Wed, 21 Oct 2015 07:28:00 GMT"))).toBe(10_000);
    expect(parseRetryAfterMs("not-a-date")).toBeUndefined();
    expect(parseRetryAfterMs(null)).toBeUndefined();
  });
});
