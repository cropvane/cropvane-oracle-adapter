# cropvane-oracle-adapter

The oracle service for **CropVane**: parametric crop insurance on Stellar. It fetches daily rainfall from a public data source, submits each season's total to the CropVane `index` contract with its own oracle key, and settles policies once their season is over.

> Status: in development on testnet. Not audited. Do not use with real funds.

Two instances with different data sources (Open-Meteo and NASA POWER) and different keys act as two independent oracles, so the index quorum means something.

## Status

| Milestone | State |
| --- | --- |
| M0 bootstrap: project, config, health route, container, CI | done |
| M2 rainfall fetch, index submissions, settlement keeper | done |

What works now: the service fetches daily rainfall for the regions in [`config/regions.json`](config/regions.json), submits each ended season's total to the `index` contract, settles ended policies, and serves the raw inputs behind every submission over HTTP ([`docs/API.md`](docs/API.md)). See [`HANDOFF.md`](HANDOFF.md) for the next step.

### On testnet

On 2026-12-03 two instances ran against the deployment in cropvane-contracts' `deployments/testnet.json`, one per data source, each with its own oracle key:

| Region, season 2025 | Open-Meteo | NASA POWER | Final index (quorum 2) |
| --- | --- | --- | --- |
| KE_MACHAK, Mar to May | 288.2 mm | 246.0 mm | 267.1 mm |
| KE_KITUI, Mar to May | 374.5 mm | 211.4 mm | 292.9 mm |
| TZ_DODOMA, Jan to Apr | 281.3 mm | 478.0 mm | 379.6 mm |

With two readings the median is their mean. The keeper then settled policy 2, a short-season product on KE_MACHAK, without any manual step: the farmer received the 50 % drought payout (settlement transaction `525788d7a14fa96cffb68e70146ea4adfe698980b9678a246bc844a66f7589a2`).

## Quick start

Requirements: Node.js 22 or newer.

```bash
git clone https://github.com/cropvane/cropvane-oracle-adapter.git
cd cropvane-oracle-adapter
npm ci
cp .env.example .env      # the M0 values work as they are for testnet
npm test
npm run dev               # http://localhost:8080/health
```

Production build: `npm run build && node dist/index.js` (reads its configuration from the environment). Container: `docker compose up --build` starts the service with PostgreSQL.

## Running an oracle

Each instance needs a PostgreSQL database, a funded testnet account whose address the `index` admin added as an oracle, and its own `DATA_SOURCE`. At start it applies migrations, then runs the jobs: fetch once a day, submit and keeper once an hour, each also right away.

```bash
npm run build
npm run migrate                 # optional: start-up applies migrations too
node dist/index.js              # server and scheduled jobs
npm run job -- fetch            # or submit, or keeper: run one job once and print the result
```

The data routes (`/regions`, `/readings/:region/:period`, `/submissions`) are rate limited to 120 requests a minute per client IP. After a contract upgrade, regenerate the bindings with `scripts/generate-bindings.sh <index id> <policy id>` (needs the Stellar CLI).

## Checks

```bash
npm run lint        # ESLint with type information, no warnings allowed
npm run typecheck   # tsc --noEmit
npm test            # vitest
npm run build
```

## Documents

| Document | What it holds |
| --- | --- |
| [`docs/API.md`](docs/API.md) | Data sources, configuration, routes, tables, jobs, contract calls: the source of truth |
| [`docs/PRD.md`](docs/PRD.md) | What the product must do and for whom |
| [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) | Every CropVane repo, milestones and starter issues |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How this service fits into CropVane |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Dated decisions |
| [Threat model](https://github.com/cropvane/cropvane-contracts/blob/main/docs/THREAT_MODEL.md) | What can go wrong across all three repos; lives in cropvane-contracts |
| [`docs/standards/`](docs/standards/) | Engineering standards shared by every CropVane repo |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | How to pick an issue and open a pull request |
| [`AGENTS.md`](AGENTS.md) | Rules for anyone, human or agent, changing this repo |

## Other CropVane repos

- [`cropvane-contracts`](https://github.com/cropvane/cropvane-contracts): the `index`, `pool` and `policy` Soroban contracts
- [`cropvane-web`](https://github.com/cropvane/cropvane-web): farmer, liquidity-provider and admin app

## License

[Apache-2.0](LICENSE)
