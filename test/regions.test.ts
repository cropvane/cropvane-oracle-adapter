import { describe, expect, it } from "vitest";
import { RegionsError, loadRegions, parseRegions, seasonDays } from "../src/regions.js";

const machakos = { id: "KE_MACHAK", name: "Machakos, Kenya", lat: -1.52, lon: 37.26 };
const season = { region: "KE_MACHAK", period: 202501, start: "2025-03-01", end: "2025-05-31" };

function issuesOf(json: unknown): string {
  try {
    parseRegions("test.json", json);
  } catch (error) {
    expect(error).toBeInstanceOf(RegionsError);
    return (error as RegionsError).issues.join("\n");
  }
  return expect.unreachable("parseRegions should throw");
}

describe("parseRegions", () => {
  it("accepts a valid file", () => {
    const file = { regions: [machakos], seasons: [season] };
    expect(parseRegions("test.json", file)).toEqual(file);
  });

  it("rejects a region id that is not a Soroban Symbol", () => {
    expect(issuesOf({ regions: [{ ...machakos, id: "KE-MACHAK" }], seasons: [] })).toContain(
      "regions.0.id",
    );
    expect(
      issuesOf({ regions: [{ ...machakos, id: "A".repeat(33) }], seasons: [] }),
    ).toContain("regions.0.id");
  });

  it("rejects coordinates out of range", () => {
    const issues = issuesOf({ regions: [{ ...machakos, lat: 91, lon: -181 }], seasons: [] });
    expect(issues).toContain("regions.0.lat");
    expect(issues).toContain("regions.0.lon");
  });

  it("rejects seasons for unknown regions, reversed dates and duplicates", () => {
    const issues = issuesOf({
      regions: [machakos],
      seasons: [
        { ...season, region: "NOWHERE" },
        { ...season, period: 1, start: "2025-06-01" },
        season,
        season,
      ],
    });
    expect(issues).toContain("seasons.0.region: unknown region");
    expect(issues).toContain("seasons.1.end: ends before it starts");
    expect(issues).toContain("seasons.3: duplicate region and period");
  });

  it("rejects duplicate region ids and bad dates", () => {
    const issues = issuesOf({
      regions: [machakos, machakos],
      seasons: [{ ...season, start: "2025-3-1" }],
    });
    expect(issues).toContain("regions.1.id: duplicate region id");
    expect(issues).toContain("seasons.0.start");
  });
});

describe("loadRegions", () => {
  it("loads the shipped config/regions.json with three regions", () => {
    const file = loadRegions("config/regions.json");
    expect(file.regions.map((region) => region.id)).toEqual(["KE_MACHAK", "KE_KITUI", "TZ_DODOMA"]);
    expect(file.seasons).toHaveLength(3);
  });

  it("reports a missing file as a RegionsError", () => {
    expect(() => loadRegions("config/missing.json")).toThrow(RegionsError);
  });
});

describe("seasonDays", () => {
  it("lists every day inclusive, across month ends", () => {
    expect(seasonDays({ start: "2025-02-27", end: "2025-03-02" })).toEqual([
      "2025-02-27",
      "2025-02-28",
      "2025-03-01",
      "2025-03-02",
    ]);
    expect(seasonDays(season)).toHaveLength(92);
  });
});
