import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type Fetch,
  SourceError,
  fetchDailyRainfall,
  fetchOpenMeteo,
  toMmX10,
} from "../src/sources.js";

const machakos = { id: "KE_MACHAK", name: "Machakos, Kenya", lat: -1.52, lon: 37.26 };

/** Responses recorded from the real APIs for Machakos, 1 March to 31 May 2025. */
const recorded = (name: string): unknown =>
  JSON.parse(readFileSync(`test/fixtures/${name}`, "utf8"));
const openMeteo = recorded("open-meteo-ke-machak-2025-mam.json");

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
      fetchOpenMeteo(machakos, "2025-03-01", "2025-05-31", fakeFetch({}, 503)),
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

describe("fetchDailyRainfall", () => {
  it("dispatches on the configured source", async () => {
    const om = await fetchDailyRainfall("open-meteo", machakos, "2025-03-01", "2025-05-31", fakeFetch(openMeteo));
    expect(total(om)).toBe(2882);
    await expect(
      fetchDailyRainfall("nasa-power", machakos, "2025-03-01", "2025-05-31", fakeFetch(openMeteo)),
    ).rejects.toThrow(SourceError);
  });
});
