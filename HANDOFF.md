# Handoff

The state of this repo for whoever works on it next, human or agent. Rewrite this file at the end of every working session; do not append a diary. Keep it under one screen.

Last updated: 2026-11-29 (M0 bootstrap session)

## Status

Current milestone: M0 bootstrap, done on branch `m0-bootstrap`; M2 (this repo's next milestone) waits for the contracts' M1.
Default branch is green: `main` holds only the project documents; `m0-bootstrap` passes lint, typecheck, 7 tests and build locally, and the built server answered `/health` and an unknown route correctly over HTTP.

## Done in the last session

- `docs/API.md` expanded: data sources, configuration, routes, tables, jobs, contract calls, milestone per item.
- Config loading, `/health`, error format, graceful shutdown; Dockerfile, compose, `.env.example`; CI; README, ARCHITECTURE, DECISIONS, CHANGELOG, LICENSE, CODE_OF_CONDUCT.

## In progress

- Nothing. `m0-bootstrap` is ready to push and open as a pull request into `main` (merge commit, not squash).

## Next step

Wait for cropvane-contracts M1 (deployed `index` and `policy` on testnet), then start M2 here: generate the contract bindings into `src/stellar/bindings/`, add the PostgreSQL migrations from `docs/API.md`, then the Open-Meteo client with recorded-response tests, one batch at a time.

## Open questions

- Missing days from a data source: block submission until filled, or submit after a cutoff and mark the season incomplete? Decide at M2 and record it in `docs/DECISIONS.md`.
- Which hosting runs the two oracle instances (each needs its own key and database).

## Things that will bite you

- The container image was not built locally (Docker Desktop was not running); CI's `container image` job builds and starts it.
- npm 11 blocks dependency install scripts by default and warns about esbuild; tsx and vitest still work because esbuild ships a prebuilt platform package.
- Rate limiting (`@fastify/rate-limit`) is required by the security checklist for public routes; add it in M2 together with the first public data route.

## Do not change without asking

- The error codes in `docs/API.md` once a version is tagged.
- The repo and organization names (checked as free on 2026-11-28).
