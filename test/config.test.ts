import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.js";

const valid = {
  STELLAR_NETWORK: "testnet",
  STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
  STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
};

describe("loadConfig", () => {
  it("accepts a valid environment and applies defaults", () => {
    const config = loadConfig(valid);
    expect(config).toEqual({ ...valid, PORT: 8080, LOG_LEVEL: "info" });
  });

  it("reads PORT and LOG_LEVEL when given", () => {
    const config = loadConfig({ ...valid, PORT: "3000", LOG_LEVEL: "debug" });
    expect(config.PORT).toBe(3000);
    expect(config.LOG_LEVEL).toBe("debug");
  });

  it("lists every invalid variable at once", () => {
    try {
      loadConfig({ STELLAR_NETWORK: "devnet", STELLAR_RPC_URL: "http://rpc.example" });
      expect.unreachable("loadConfig should throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const issues = (error as ConfigError).issues.join("\n");
      expect(issues).toContain("STELLAR_NETWORK");
      expect(issues).toContain("STELLAR_RPC_URL");
      expect(issues).toContain("STELLAR_NETWORK_PASSPHRASE");
    }
  });

  it("rejects a port outside 1-65535", () => {
    expect(() => loadConfig({ ...valid, PORT: "70000" })).toThrow(ConfigError);
  });
});
