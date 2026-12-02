import { randomBytes } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import pg from "pg";
import { type Db, createDb, migrate } from "../src/db.js";

/**
 * PostgreSQL for tests, from TEST_DATABASE_URL (CI starts a postgres service;
 * locally: `docker compose up db` and the URL in CONTRIBUTING.md). Database
 * tests are skipped, loudly, when it is not set.
 */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
if (!TEST_DATABASE_URL) {
  console.warn("TEST_DATABASE_URL is not set: database tests are skipped");
}

/**
 * A migrated database in a fresh schema of its own, so test files never see
 * each other's rows. `drop()` removes the schema and closes the pool.
 */
export async function testDb(): Promise<{ db: Db; drop: () => Promise<void> }> {
  const url = TEST_DATABASE_URL ?? "";
  const schema = `t_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.end();

  const withSchema = new URL(url);
  withSchema.searchParams.set("options", `-c search_path=${schema}`);
  const db = createDb(withSchema.toString());
  await migrate(db);
  return {
    db,
    drop: async () => {
      await db.query(`DROP SCHEMA ${schema} CASCADE`);
      await db.end();
    },
  };
}

/**
 * A complete, valid environment for tests: the contract ids deployed on
 * testnet at M1, and an oracle secret key generated per run.
 */
export function validEnv(): Record<string, string> {
  return {
    STELLAR_NETWORK: "testnet",
    STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
    STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
    INDEX_CONTRACT_ID: "CCTUCYF6ABAMA7JDDLT44F6I27O6PQCKUXSQNDOZ4INUDK7TLZHFORRQ",
    POLICY_CONTRACT_ID: "CBC4IS7EFMFIBRDNYMV4BFKQMP4P4NPXYQYL3PVQMALIF7VNCMXOQI7E",
    DATABASE_URL: "postgres://cropvane:cropvane@localhost:5432/cropvane",
    DATA_SOURCE: "open-meteo",
    ORACLE_SECRET_KEY: Keypair.random().secret(),
  };
}
