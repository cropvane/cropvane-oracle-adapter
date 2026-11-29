# Changelog

All notable changes to this repo are recorded here. The format follows Keep a Changelog.

## [Unreleased]

### Added (M0 bootstrap)

- `docs/API.md` specifying the data sources, configuration, routes, database tables, jobs and contract calls, each marked with its milestone.
- TypeScript project on Node 22 with strict compiler settings, typed ESLint, vitest and exact dependency pins.
- Validated configuration loading that lists every invalid variable at once.
- `GET /health`, the `{ error: { code, message } }` format for unknown routes, validation and internal errors, and graceful shutdown.
- Container image running as a non-root user, and a compose file with PostgreSQL.
- CI: lint, typecheck, tests, build, a container start-up check, `npm audit` and a gitleaks history scan, with actions pinned to commit SHAs.
- Apache-2.0 licence and Contributor Covenant code of conduct.
