import type { FastifyInstance } from "fastify";
import type { Db } from "./db.js";
import type { RegionsFile } from "./regions.js";
import type { DataSource } from "./sources.js";
import {
  decodeSubmissionCursor,
  getSubmission,
  listSubmissions,
  seasonReadings,
  type Status,
} from "./store.js";

/** The M2 routes of docs/API.md ("HTTP routes"). */

export interface RouteDeps {
  db: Db;
  regions: RegionsFile;
  source: DataSource;
}

const STATUSES = ["pending", "confirmed", "failed"] as const;
const nullable = (type: string) => ({ type: [type, "null"] });

const regionSchema = {
  type: "object",
  required: ["id", "name", "lat", "lon"],
  additionalProperties: false,
  properties: { id: { type: "string" }, name: { type: "string" }, lat: { type: "number" }, lon: { type: "number" } },
} as const;

const seasonSchema = {
  type: "object",
  required: ["region", "period", "start", "end"],
  additionalProperties: false,
  properties: {
    region: { type: "string" },
    period: { type: "integer" },
    start: { type: "string" },
    end: { type: "string" },
  },
} as const;

const submissionSchema = {
  type: "object",
  required: ["region", "period", "rainfall_mm_x10", "observed_at", "tx_hash", "status", "error", "created_at"],
  additionalProperties: false,
  properties: {
    region: { type: "string" },
    period: { type: "integer" },
    rainfall_mm_x10: { type: "integer" },
    observed_at: { type: "integer" },
    tx_hash: nullable("string"),
    status: { type: "string", enum: STATUSES },
    error: nullable("string"),
    created_at: { type: "string" },
  },
} as const;

const notFound = (message: string) => ({ error: { code: "NOT_FOUND", message } });

export function registerRoutes(app: FastifyInstance, deps: RouteDeps): void {
  app.get(
    "/regions",
    {
      schema: {
        response: {
          200: {
            type: "object",
            required: ["regions", "seasons"],
            additionalProperties: false,
            properties: {
              regions: { type: "array", items: regionSchema },
              seasons: { type: "array", items: seasonSchema },
            },
          },
        },
      },
    },
    () => deps.regions,
  );

  app.get<{ Params: { region: string; period: number } }>(
    "/readings/:region/:period",
    {
      schema: {
        params: {
          type: "object",
          required: ["region", "period"],
          properties: { region: { type: "string", maxLength: 32 }, period: { type: "integer", minimum: 0, maximum: 4294967295 } },
        },
        response: {
          200: {
            type: "object",
            required: ["region", "period", "source", "days", "complete", "total_mm_x10", "submission"],
            additionalProperties: false,
            properties: {
              region: { type: "string" },
              period: { type: "integer" },
              source: { type: "string" },
              days: {
                type: "array",
                items: {
                  type: "object",
                  required: ["date", "rainfall_mm_x10"],
                  additionalProperties: false,
                  properties: { date: { type: "string" }, rainfall_mm_x10: nullable("integer") },
                },
              },
              complete: { type: "boolean" },
              total_mm_x10: nullable("integer"),
              submission: {
                type: ["object", "null"],
                required: ["tx_hash", "observed_at", "status"],
                additionalProperties: false,
                properties: {
                  tx_hash: nullable("string"),
                  observed_at: { type: "integer" },
                  status: { type: "string", enum: STATUSES },
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const { region, period } = request.params;
      const season = deps.regions.seasons.find((s) => s.region === region && s.period === period);
      if (!season) return reply.code(404).send(notFound(`No season ${String(period)} for region ${region}`));
      const readings = await seasonReadings(deps.db, season, deps.source);
      const submission = await getSubmission(deps.db, region, period);
      return {
        region,
        period,
        source: deps.source,
        ...readings,
        submission: submission
          ? { tx_hash: submission.tx_hash, observed_at: submission.observed_at, status: submission.status }
          : null,
      };
    },
  );

  app.get<{ Querystring: { status?: Status; limit: number; cursor?: string } }>(
    "/submissions",
    {
      schema: {
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            status: { type: "string", enum: STATUSES },
            limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
            cursor: { type: "string", maxLength: 512 },
          },
        },
        response: {
          200: {
            type: "object",
            required: ["items", "next_cursor"],
            additionalProperties: false,
            properties: { items: { type: "array", items: submissionSchema }, next_cursor: nullable("string") },
          },
        },
      },
    },
    async (request, reply) => {
      const { status, limit, cursor } = request.query;
      const after = cursor === undefined ? undefined : decodeSubmissionCursor(cursor);
      if (after === null) {
        return reply.code(400).send({ error: { code: "INVALID_PARAMS", message: "cursor is not a next_cursor from this service" } });
      }
      return listSubmissions(deps.db, { ...(status ? { status } : {}), limit, ...(after ? { after } : {}) });
    },
  );
}
