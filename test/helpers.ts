import { Keypair } from "@stellar/stellar-sdk";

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
