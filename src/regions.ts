import { readFileSync } from "node:fs";
import { z } from "zod";

/**
 * Regions and seasons this oracle covers, from `REGIONS_FILE`
 * (docs/API.md, "Configuration").
 */

/** A Soroban `Symbol`: letters, digits and `_`, at most 32 characters. */
const SymbolId = z.string().regex(/^[A-Za-z0-9_]{1,32}$/, {
  error: "must be 1-32 letters, digits or _ (a Soroban Symbol)",
});

const IsoDate = z.iso.date({ error: "must be a date as YYYY-MM-DD" });

const RegionSchema = z.object({
  id: SymbolId,
  name: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

const SeasonSchema = z.object({
  region: SymbolId,
  period: z.number().int().min(0).max(0xffffffff),
  start: IsoDate,
  end: IsoDate,
});

const RegionsFileSchema = z
  .object({
    regions: z.array(RegionSchema).min(1),
    seasons: z.array(SeasonSchema),
  })
  .superRefine((file, ctx) => {
    const ids = new Set<string>();
    file.regions.forEach((region, i) => {
      if (ids.has(region.id)) {
        ctx.addIssue({ code: "custom", path: ["regions", i, "id"], message: "duplicate region id" });
      }
      ids.add(region.id);
    });
    const seasons = new Set<string>();
    file.seasons.forEach((season, i) => {
      if (!ids.has(season.region)) {
        ctx.addIssue({ code: "custom", path: ["seasons", i, "region"], message: "unknown region" });
      }
      if (season.start > season.end) {
        ctx.addIssue({ code: "custom", path: ["seasons", i, "end"], message: "ends before it starts" });
      }
      const key = `${season.region}/${String(season.period)}`;
      if (seasons.has(key)) {
        ctx.addIssue({ code: "custom", path: ["seasons", i], message: "duplicate region and period" });
      }
      seasons.add(key);
    });
  });

export type Region = z.infer<typeof RegionSchema>;
export type Season = z.infer<typeof SeasonSchema>;
export type RegionsFile = z.infer<typeof RegionsFileSchema>;

/** Thrown when the regions file is unreadable or invalid; lists every problem. */
export class RegionsError extends Error {
  readonly issues: string[];

  constructor(file: string, issues: string[]) {
    super(`Invalid regions file ${file}:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`);
    this.name = "RegionsError";
    this.issues = issues;
  }
}

export function parseRegions(file: string, json: unknown): RegionsFile {
  const result = RegionsFileSchema.safeParse(json);
  if (!result.success) {
    throw new RegionsError(
      file,
      result.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`),
    );
  }
  return result.data;
}

export function loadRegions(file: string): RegionsFile {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new RegionsError(file, [error instanceof Error ? error.message : String(error)]);
  }
  return parseRegions(file, json);
}

/** Every date from `start` to `end` inclusive, as YYYY-MM-DD (UTC). */
export function seasonDays(season: Pick<Season, "start" | "end">): string[] {
  const days: string[] = [];
  const end = Date.parse(`${season.end}T00:00:00Z`);
  for (let t = Date.parse(`${season.start}T00:00:00Z`); t <= end; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}
