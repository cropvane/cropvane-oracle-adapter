import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "../src/config.js";
import type { Db } from "../src/db.js";
import { loadRegions } from "../src/regions.js";
import { VERSION, buildServer } from "../src/server.js";
import { validEnv } from "./helpers.js";

const config = loadConfig(validEnv());
const defaultRegions = loadRegions("config/regions.json");

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("GET /health", () => {
  it("reports status, version, network and empty regions when no routes are wired", async () => {
    app = buildServer(config, { logger: false });
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok", version: VERSION, network: "testnet", regions: [] });
  });

  it("lists every region from config/regions.json with its last_fetch_at or null", async () => {
    const db = {
      query: vi.fn().mockResolvedValue({
        rows: [{ region: "KE_MACHAK", last_fetch_at: "2026-05-01T06:00:00Z" }],
      }),
      end: vi.fn(),
    } as unknown as Db;

    app = buildServer(config, {
      logger: false,
      routes: { db, regions: defaultRegions, source: "open-meteo" },
    });
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: "ok",
      version: VERSION,
      network: "testnet",
      regions: [
        { region: "KE_MACHAK", last_fetch_at: "2026-05-01T06:00:00Z" },
        { region: "KE_KITUI", last_fetch_at: null },
        { region: "TZ_DODOMA", last_fetch_at: null },
      ],
    });
  });

  it("returns 200 with status degraded when the database is unreachable", async () => {
    const db = {
      query: vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED")),
      end: vi.fn(),
    } as unknown as Db;

    app = buildServer(config, {
      logger: false,
      routes: { db, regions: defaultRegions, source: "open-meteo" },
    });
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: "degraded",
      version: VERSION,
      network: "testnet",
      regions: [
        { region: "KE_MACHAK", last_fetch_at: null },
        { region: "KE_KITUI", last_fetch_at: null },
        { region: "TZ_DODOMA", last_fetch_at: null },
      ],
    });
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
