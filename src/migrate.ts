import { createDb, migrate } from "./db.js";

/** `npm run migrate`: applies pending migrations to DATABASE_URL. */
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const db = createDb(databaseUrl);
migrate(db).then(
  async (applied) => {
    console.log(applied.length ? `applied ${applied.join(", ")}` : "already up to date");
    await db.end();
  },
  async (error: unknown) => {
    console.error(error);
    await db.end();
    process.exit(1);
  },
);
