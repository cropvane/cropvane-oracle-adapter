import { readFileSync } from "node:fs";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { Config } from "./config.js";
import { type RouteDeps, registerRoutes } from "./routes.js";
import { lastFetchByRegion } from "./store.js";

/** Error codes returned in `{ error: { code, message } }`; see docs/API.md. */
export type ErrorCode = "INVALID_PARAMS" | "NOT_FOUND" | "RATE_LIMITED" | "INTERNAL";

const packageJson = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

export const VERSION = packageJson.version;

const errorBody = (code: ErrorCode, message: string) => ({ error: { code, message } });

const healthResponse = {
  200: {
    type: "object",
    required: ["status", "version", "network", "regions"],
    additionalProperties: false,
    properties: {
      status: { type: "string", enum: ["ok", "degraded"] },
      version: { type: "string" },
      network: { type: "string", enum: ["testnet", "mainnet"] },
      regions: {
        type: "array",
        items: {
          type: "object",
          required: ["region", "last_fetch_at"],
          additionalProperties: false,
          properties: {
            region: { type: "string" },
            last_fetch_at: { type: ["string", "null"] },
          },
        },
      },
    },
  },
} as const;

/** Requests a minute per client IP on every route except /health. */
export const RATE_LIMIT_PER_MINUTE = 120;

export interface ServerOptions {
  logger?: boolean;
  /** The data routes; without them only /health is served. */
  routes?: RouteDeps;
}

export function buildServer(config: Config, options: ServerOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger === false ? false : { level: config.LOG_LEVEL },
  });

  // cropvane-web reads /readings from the browser, which needs CORS headers
  // for the web app's origin. Read-only API, so GET (and preflight) only.
  if (config.CORS_ORIGINS.length > 0) {
    void app.register(cors, { origin: config.CORS_ORIGINS, methods: ["GET"] });
  }

  const routes = options.routes;

  app.get("/health", { schema: { response: healthResponse }, config: { rateLimit: false } }, async (request) => {
    if (!routes) {
      return {
        status: "ok" as const,
        version: VERSION,
        network: config.STELLAR_NETWORK,
        regions: [],
      };
    }

    const configuredRegions = routes.regions.regions;
    try {
      const fetched = await lastFetchByRegion(routes.db);
      return {
        status: "ok" as const,
        version: VERSION,
        network: config.STELLAR_NETWORK,
        regions: configuredRegions.map((r) => ({
          region: r.id,
          last_fetch_at: fetched.get(r.id) ?? null,
        })),
      };
    } catch (error) {
      request.log.warn({ err: error }, "health check database query failed");
      return {
        status: "degraded" as const,
        version: VERSION,
        network: config.STELLAR_NETWORK,
        regions: configuredRegions.map((r) => ({
          region: r.id,
          last_fetch_at: null,
        })),
      };
    }
  });

  if (routes) {
    // Inside a plugin registered after rate-limit, so its hook sees these routes.
    void app.register(rateLimit, { max: RATE_LIMIT_PER_MINUTE, timeWindow: "1 minute" });
    void app.register((scope, _opts, done) => {
      registerRoutes(scope, routes);
      done();
    });
  }

  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send(errorBody("NOT_FOUND", `No route for ${request.method} ${request.url}`)),
  );

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error.validation) {
      return reply.code(400).send(errorBody("INVALID_PARAMS", error.message));
    }
    if (error.statusCode === 429) {
      return reply.code(429).send(errorBody("RATE_LIMITED", "Too many requests"));
    }
    // Never send internal details to the client; they go to the log only.
    request.log.error({ err: error }, "unhandled error");
    return reply.code(500).send(errorBody("INTERNAL", "Internal error"));
  });

  return app;
}
