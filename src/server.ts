import { readFileSync } from "node:fs";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { Config } from "./config.js";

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
    required: ["status", "version", "network"],
    additionalProperties: false,
    properties: {
      status: { type: "string", const: "ok" },
      version: { type: "string" },
      network: { type: "string", enum: ["testnet", "mainnet"] },
    },
  },
} as const;

export function buildServer(config: Config, options: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger === false ? false : { level: config.LOG_LEVEL },
  });

  app.get("/health", { schema: { response: healthResponse } }, () => ({
    status: "ok" as const,
    version: VERSION,
    network: config.STELLAR_NETWORK,
  }));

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
