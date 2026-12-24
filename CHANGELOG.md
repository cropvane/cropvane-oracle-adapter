# Changelog

All notable changes to this repo are recorded here. The format follows Keep a Changelog.

## [Unreleased]

### Added (Wave readiness)

- Keeper archived-policy restoration: when `get_policy` or `settle` simulation reports archived ledger entries (`ExpiredState` / `restorePreamble`), the keeper submits `RestoreFootprintOp` first, logs the restore transaction, and settles the policy (#5).
- `CORS_ORIGINS`: browser origins allowed to call the API, so cropvane-web can read `GET /readings` from another address. GET and preflight only; none by default.

### Added (M2 oracle)

- Regions and seasons file (`config/regions.json`, validated with zod): Machakos and Kitui in Kenya, Dodoma in Tanzania.
- Open-Meteo and NASA POWER daily rainfall clients, tested against recorded responses.
- PostgreSQL migrations and a migration runner with an advisory lock.
- Fetch job (daily), submit job (hourly) and settlement keeper (hourly) with a scheduler that never overlaps a job with itself, and `npm run job` to run one job once.
- Contract bindings generated from the testnet deployment, behind a `Chain` interface that maps contract errors to codes.
- `GET /regions`, `GET /readings/:region/:period` and paginated `GET /submissions`, rate limited per client IP.
- Verified on testnet: two instances finalized three regions' 2025 indexes, and the keeper settled a policy on its own.

### Changed (M2 oracle)

- `observed_at` is set 60 seconds before the sum, so it is never ahead of the ledger used for simulation.
- The CI container check runs with PostgreSQL.

### Added (M0 bootstrap)

- `docs/API.md` specifying the data sources, configuration, routes, database tables, jobs and contract calls, each marked with its milestone.
- TypeScript project on Node 22 with strict compiler settings, typed ESLint, vitest and exact dependency pins.
- Validated configuration loading that lists every invalid variable at once.
- `GET /health`, the `{ error: { code, message } }` format for unknown routes, validation and internal errors, and graceful shutdown.
- Container image running as a non-root user, and a compose file with PostgreSQL.
- CI: lint, typecheck, tests, build, a container start-up check, `npm audit` and a gitleaks history scan, with actions pinned to commit SHAs.
- Apache-2.0 licence and Contributor Covenant code of conduct.
