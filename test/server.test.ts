import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "../src/config.js";
import { VERSION, buildServer } from "../src/server.js";
import { validEnv } from "./helpers.js";

const config = loadConfig(validEnv());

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

describe("CORS", () => {
  const withCors = loadConfig({ ...validEnv(), CORS_ORIGINS: "https://cropvane.example.org" });

  it("allows a configured origin", async () => {
    app = buildServer(withCors, { logger: false });
    const response = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://cropvane.example.org" },
    });
    expect(response.headers["access-control-allow-origin"]).toBe("https://cropvane.example.org");
  });

  it("answers a preflight for GET", async () => {
    app = buildServer(withCors, { logger: false });
    const response = await app.inject({
      method: "OPTIONS",
      url: "/health",
      headers: { origin: "https://cropvane.example.org", "access-control-request-method": "GET" },
    });
    expect(response.statusCode).toBe(204);
    expect(response.headers["access-control-allow-methods"]).toBe("GET");
  });

  it("sends no CORS header to other origins", async () => {
    app = buildServer(withCors, { logger: false });
    const response = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://evil.example.com" },
    });
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("sends no CORS header when no origin is configured", async () => {
    app = buildServer(config, { logger: false });
    const response = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://cropvane.example.org" },
    });
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
