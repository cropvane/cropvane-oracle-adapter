import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.js";
import { validEnv } from "./helpers.js";

function issuesOf(env: Record<string, string>): string {
  try {
    loadConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as ConfigError).issues.join("\n");
  }
  return expect.unreachable("loadConfig should throw");
}

describe("loadConfig", () => {
  it("accepts a valid environment and applies defaults", () => {
    const env = validEnv();
    expect(loadConfig(env)).toEqual({
      ...env,
      PORT: 8080,
      LOG_LEVEL: "info",
      REGIONS_FILE: "config/regions.json",
      DIVERGENCE_WARN_PCT: 25,
      CORS_ORIGINS: [],
    });
  });

  it("splits CORS_ORIGINS and trims spaces and trailing slashes", () => {
    const config = loadConfig({
      ...validEnv(),
      CORS_ORIGINS: "https://cropvane.example.org/, http://localhost:3000 ,",
    });
    expect(config.CORS_ORIGINS).toEqual(["https://cropvane.example.org", "http://localhost:3000"]);
  });

  it("rejects CORS origins that are not https, or http off localhost", () => {
    expect(issuesOf({ ...validEnv(), CORS_ORIGINS: "http://cropvane.example.org" })).toContain("CORS_ORIGINS");
    expect(issuesOf({ ...validEnv(), CORS_ORIGINS: "*" })).toContain("CORS_ORIGINS");
    expect(issuesOf({ ...validEnv(), CORS_ORIGINS: "https://a.example.org/path" })).toContain("CORS_ORIGINS");
  });

  it("reads PORT, LOG_LEVEL and REGIONS_FILE when given", () => {
    const config = loadConfig({
      ...validEnv(),
      PORT: "3000",
      LOG_LEVEL: "debug",
      REGIONS_FILE: "other.json",
    });
    expect(config.PORT).toBe(3000);
    expect(config.LOG_LEVEL).toBe("debug");
    expect(config.REGIONS_FILE).toBe("other.json");
  });

  it("lists every invalid variable at once", () => {
    const issues = issuesOf({ STELLAR_NETWORK: "devnet", STELLAR_RPC_URL: "http://rpc.example" });
    for (const name of [
      "STELLAR_NETWORK",
      "STELLAR_RPC_URL",
      "STELLAR_NETWORK_PASSPHRASE",
      "INDEX_CONTRACT_ID",
      "POLICY_CONTRACT_ID",
      "DATABASE_URL",
      "DATA_SOURCE",
      "ORACLE_SECRET_KEY",
    ]) {
      expect(issues).toContain(name);
    }
  });

  it("rejects a port outside 1-65535", () => {
    expect(() => loadConfig({ ...validEnv(), PORT: "70000" })).toThrow(ConfigError);
  });

  it("rejects malformed contract ids, database URL and data source", () => {
    const issues = issuesOf({
      ...validEnv(),
      INDEX_CONTRACT_ID: "GCIPMBP7MQBGNQF24YYE6454XIBY7LJEWM3UGSD2R5LPJNXLIUART5TR",
      POLICY_CONTRACT_ID: "C_REPLACE_WITH_POLICY_CONTRACT_ID",
      DATABASE_URL: "mysql://localhost/cropvane",
      DATA_SOURCE: "weather-channel",
    });
    expect(issues).toContain("INDEX_CONTRACT_ID: must be a contract id");
    expect(issues).toContain("POLICY_CONTRACT_ID: must be a contract id");
    expect(issues).toContain("DATABASE_URL: must be a postgres:// connection string");
    expect(issues).toContain("DATA_SOURCE");
  });

  it("rejects a public key as the secret without echoing the value", () => {
    const notASecret = Keypair.random().publicKey();
    const issues = issuesOf({ ...validEnv(), ORACLE_SECRET_KEY: notASecret });
    expect(issues).toContain("ORACLE_SECRET_KEY: must be a Stellar secret key");
    expect(issues).not.toContain(notASecret);
  });

  it("never echoes a near-miss secret key in the error", () => {
    const almost = `${Keypair.random().secret().slice(0, -1)}A`;
    const issues = issuesOf({ ...validEnv(), ORACLE_SECRET_KEY: almost });
    expect(issues).not.toContain(almost.slice(1, 20));
  });
});

describe("DIVERGENCE_WARN_PCT", () => {
  it("defaults to 25, accepts custom values, and rejects negative numbers", () => {
    expect(loadConfig(validEnv()).DIVERGENCE_WARN_PCT).toBe(25);
    expect(loadConfig({ ...validEnv(), DIVERGENCE_WARN_PCT: "15" }).DIVERGENCE_WARN_PCT).toBe(15);
    expect(() => loadConfig({ ...validEnv(), DIVERGENCE_WARN_PCT: "-5" })).toThrow("DIVERGENCE_WARN_PCT");
  });
});
