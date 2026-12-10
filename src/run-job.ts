import { loadConfig } from "./config.js";
import { createDb, migrate } from "./db.js";
import { runFetchJob } from "./jobs/fetch.js";
import { runKeeperJob } from "./jobs/keeper.js";
import { runSubmitJob } from "./jobs/submit.js";
import { loadRegions } from "./regions.js";
import { stellarChain } from "./stellar/chain.js";

/** `npm run job -- <fetch|submit|keeper>`: runs one job once and prints its result. */
const JOBS = ["fetch", "submit", "keeper"] as const;
const name = process.argv[2];
if (!JOBS.includes(name as (typeof JOBS)[number])) {
  console.error(`usage: npm run job -- <${JOBS.join("|")}>`);
  process.exit(1);
}

const config = loadConfig(process.env);
const regions = loadRegions(config.REGIONS_FILE);
const db = createDb(config.DATABASE_URL);
const log = {
  info: (obj: object, msg: string) => {
    console.log(msg, JSON.stringify(obj));
  },
  error: (obj: object, msg: string) => {
    console.error(msg, JSON.stringify(obj));
  },
};
const now = () => new Date();
const source = config.DATA_SOURCE;

async function run(): Promise<unknown> {
  await migrate(db);
  const chain = stellarChain(config);
  if (name === "fetch") return runFetchJob({ db, regions, source, now, log });
  if (name === "submit") return runSubmitJob({ db, regions, source, chain, now, log, divergenceWarnPct: config.DIVERGENCE_WARN_PCT });
  return runKeeperJob({ db, chain, now, log });
}

run().then(
  async (result) => {
    console.log(JSON.stringify(result, null, 2));
    await db.end();
  },
  async (error: unknown) => {
    console.error(error);
    await db.end();
    process.exit(1);
  },
);
