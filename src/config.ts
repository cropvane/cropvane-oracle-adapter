import { StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";

/**
 * Service configuration, read once from the environment at start-up.
 * Variables are documented in docs/API.md ("Configuration") and .env.example.
 * Error messages never include a variable's value, so the oracle secret key
 * cannot leak into logs.
 */
const ContractId = z
  .string()
  .refine((value) => StrKey.isValidContract(value), { error: "must be a contract id (C...)" });

const ConfigSchema = z.object({
  STELLAR_NETWORK: z.enum(["testnet", "mainnet"]),
  STELLAR_RPC_URL: z.url({ protocol: /^https$/, error: "must be an https URL" }),
  STELLAR_NETWORK_PASSPHRASE: z.string().min(1, "must not be empty"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  INDEX_CONTRACT_ID: ContractId,
  POLICY_CONTRACT_ID: ContractId,
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: "must be a postgres:// connection string",
  }),
  DATA_SOURCE: z.enum(["open-meteo", "nasa-power"]),
  ORACLE_SECRET_KEY: z
    .string()
    .refine((value) => StrKey.isValidEd25519SecretSeed(value), {
      error: "must be a Stellar secret key (S...)",
    }),
  REGIONS_FILE: z.string().min(1).default("config/regions.json"),
});

export type Config = z.infer<typeof ConfigSchema>;

/** Thrown when the environment is invalid; lists every problem at once. */
export class ConfigError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Invalid configuration:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`);
    this.name = "ConfigError";
    this.issues = issues;
  }
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = ConfigSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`),
    );
  }
  return result.data;
}
