import { z } from "zod";

/**
 * Service configuration, read once from the environment at start-up.
 * Variables are documented in docs/API.md ("Configuration") and .env.example.
 * Variables required only from M2 are not read yet.
 */
const ConfigSchema = z.object({
  STELLAR_NETWORK: z.enum(["testnet", "mainnet"]),
  STELLAR_RPC_URL: z.url({ protocol: /^https$/, error: "must be an https URL" }),
  STELLAR_NETWORK_PASSPHRASE: z.string().min(1, "must not be empty"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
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
