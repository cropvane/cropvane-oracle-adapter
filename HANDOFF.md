# Handoff

The state of this repo for whoever works on it next, human or agent. Rewrite this file at the end of every working session; do not append a diary. Keep it under one screen.

Last updated: 2026-12-03 (M2 oracle session)

## Status

Current milestone: M2 oracle, done on branch `m2-oracle`, which starts from `m0-bootstrap` (M0 pull request #1 still open). Locally: lint, typecheck, 62 tests (with `TEST_DATABASE_URL`) and build pass.
Verified on testnet on 2026-12-03: two instances (Open-Meteo with `cropvane-oracle-1`, NASA POWER with `cropvane-oracle-2`) submitted the 2025 seasons of KE_MACHAK, KE_KITUI and TZ_DODOMA, and all three indexes are final. The keeper settled policy 2 by itself and the farmer received the drought payout. The figures are in the README.

## Done in the last session

- Regions file, both data sources, migrations, the store, the fetch, submit and keeper jobs, a scheduler, `npm run job`.
- Generated contract bindings with a fix-up for type-only imports; `Chain` interface with a fake for the tests.
- `/regions`, `/readings`, keyset-paginated `/submissions`, rate limit.
- CI container check now has PostgreSQL. Decisions: missing days block a season, `observed_at` minus 60 s, keepers on every instance, generated bindings.

## In progress

- Nothing. Open the M2 pull request once M0 (#1) is merged, into `main` with a merge commit.

## Next step

After M0 and M2 merge: cropvane-web M3 reads `GET /readings` from these instances, so decide where the two instances are hosted (open question below) and put their URLs in the web repo's configuration.

## Open questions

- Hosting for the two oracle instances: each needs its own key, database and always-on process.
- Seasons for 2026 in `config/regions.json` once products for them exist.

## Things that will bite you

- Database tests need `TEST_DATABASE_URL`. Locally a native Windows PostgreSQL may hold port 5432; run the test container on 5433 (CONTRIBUTING.md).
- Read-only contract calls still need an existing account for simulation, so a freshly generated, unfunded oracle key fails every call until it is funded.
- `ORDER BY created_at` in a query that also selects a formatted `created_at` sorts by the text alias; qualify the column (`submissions.created_at`).
- Python or editors on Windows may write CRLF; git normalizes, but keep new files LF.

## Do not change without asking

- The error codes in `docs/API.md` once a version is tagged.
- The repo and organization names (checked as free on 2026-11-28).
