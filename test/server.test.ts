import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "../src/config.js";
import { VERSION, buildServer } from "../src/server.js";

const config = loadConfig({
  STELLAR_NETWORK: "testnet",
  STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
  STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
});

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("GET /health", () => {
  it("reports status, version and network", async () => {
    app = buildServer(config, { logger: false });
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok", version: VERSION, network: "testnet" });
  });
});

describe("errors", () => {
  it("answers an unknown route with NOT_FOUND", async () => {
    app = buildServer(config, { logger: false });
    const response = await app.inject({ method: "GET", url: "/nope" });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: "NOT_FOUND", message: "No route for GET /nope" },
    });
  });

  it("hides internal error details behind INTERNAL", async () => {
    app = buildServer(config, { logger: false });
    app.get("/boom", () => {
      throw new Error("database password is hunter2");
    });
    const response = await app.inject({ method: "GET", url: "/boom" });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: { code: "INTERNAL", message: "Internal error" } });
    expect(response.body).not.toContain("hunter2");
  });
});
