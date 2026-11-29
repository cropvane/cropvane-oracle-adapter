# cropvane-oracle-adapter

The oracle service for **CropVane**: parametric crop insurance on Stellar. It fetches daily rainfall from a public data source, submits each season's total to the CropVane `index` contract with its own oracle key, and settles policies once their season is over.

> Status: in development on testnet. Not audited. Do not use with real funds.

Two instances with different data sources (Open-Meteo and NASA POWER) and different keys act as two independent oracles, so the index quorum means something.

## Status

| Milestone | State |
| --- | --- |
| M0 bootstrap: project, config, health route, container, CI | done |
| M2 rainfall fetch, index submissions, settlement keeper | after the contracts' M1 |

What works now: the service validates its configuration (listing every problem at once), serves `GET /health`, returns the documented error format, and shuts down cleanly. Everything else in [`docs/API.md`](docs/API.md) is marked with the milestone that adds it. See [`HANDOFF.md`](HANDOFF.md) for the next step.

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
| [`docs/standards/`](docs/standards/) | Engineering standards shared by every CropVane repo |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | How to pick an issue and open a pull request |
| [`AGENTS.md`](AGENTS.md) | Rules for anyone, human or agent, changing this repo |

## Other CropVane repos

- [`cropvane-contracts`](https://github.com/cropvane/cropvane-contracts): the `index`, `pool` and `policy` Soroban contracts
- [`cropvane-web`](https://github.com/cropvane/cropvane-web): farmer, liquidity-provider and admin app

## License

[Apache-2.0](LICENSE)
