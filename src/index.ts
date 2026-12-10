import { ConfigError, loadConfig } from "./config.js";
import { createDb, migrate } from "./db.js";
import { runFetchJob } from "./jobs/fetch.js";
import { runKeeperJob } from "./jobs/keeper.js";
import { runSubmitJob } from "./jobs/submit.js";
import { loadRegions } from "./regions.js";
import { startScheduler } from "./scheduler.js";
import { buildServer } from "./server.js";
import { stellarChain } from "./stellar/chain.js";

const HOUR = 3_600_000;

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const regions = loadRegions(config.REGIONS_FILE);
  const db = createDb(config.DATABASE_URL);
  const applied = await migrate(db);
  const chain = stellarChain(config);
  const now = () => new Date();
  const source = config.DATA_SOURCE;

  const app = buildServer(config, { routes: { db, regions, source } });
  const log = app.log;
  if (applied.length) log.info({ applied }, "applied migrations");
  log.info({ oracle: chain.oracle, source, regions: regions.regions.length }, "oracle starting");

  const scheduler = startScheduler(
    [
      { name: "fetch", everyMs: 24 * HOUR, run: () => runFetchJob({ db, regions, source, now, log }) },
      { name: "submit", everyMs: HOUR, run: () => runSubmitJob({ db, regions, source, chain, now, log, divergenceWarnPct: config.DIVERGENCE_WARN_PCT }) },
      { name: "keeper", everyMs: HOUR, run: () => runKeeperJob({ db, chain, now, log }) },
    ],
    log,
  );

  const shutdown = (signal: string) => {
    log.info({ signal }, "shutting down");
    Promise.all([app.close(), scheduler.stop()])
      .then(() => db.end())
      .then(
        () => process.exit(0),
        (error: unknown) => {
          log.error({ err: error }, "error during shutdown");
          process.exit(1);
        },
      );
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  await app.listen({ host: "0.0.0.0", port: config.PORT });
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    console.error(error.message);
  } else {
    console.error(error);
  }
  process.exit(1);
});
