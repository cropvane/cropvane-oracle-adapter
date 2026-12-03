# Architecture: cropvane-oracle-adapter

How this repo fits into CropVane and how it is built inside. Update it in the same pull request as any change that adds a component, a dependency between repos, or a trust boundary.

## The project as a whole

```mermaid
flowchart LR
  Farmer[Farmer wallet] -->|buy_policy| Policy
  LP[Liquidity provider] -->|deposit / withdraw| Pool
  Oracle1[Oracle adapter A] -->|submit_reading| Index
  Oracle2[Oracle adapter B] -->|submit_reading| Index
  Policy -->|reserve / pay| Pool
  Policy -->|read index| Index
  Keeper[Settlement keeper] -->|settle| Policy
  Web[cropvane-web] --> Policy
  Web --> Pool
```

| Repo | What it is |
| --- | --- |
| [`cropvane-contracts`](https://github.com/cropvane/cropvane-contracts) | Soroban smart contracts (Rust) |
| [`cropvane-oracle-adapter`](https://github.com/cropvane/cropvane-oracle-adapter) | TypeScript service (Fastify, PostgreSQL) |
| [`cropvane-web`](https://github.com/cropvane/cropvane-web) | Web front end (Next.js, TypeScript) |

This repo: **cropvane-oracle-adapter** (TypeScript service (Fastify, PostgreSQL)).

## Inside this repo

| Component | Path | Responsibility | M |
| --- | --- | --- | --- |
| Configuration | `src/config.ts` | Read and validate environment variables once; refuse to start on any invalid value | M0 |
| HTTP server | `src/server.ts` | Fastify app, routes with declared schemas, the `{ error: { code, message } }` format | M0 |
| Entry point | `src/index.ts` | Start the server, shut down on SIGINT/SIGTERM | M0 |
| Data sources | `src/sources/` | Open-Meteo and NASA POWER clients converting to tenths of a millimetre | M2 |
| Stellar | `src/stellar/` | RPC client, generated contract bindings, transaction signing with the oracle key | M2 |
| Jobs | `src/jobs/` | fetch, submit and keeper loops, each idempotent | M2 |
| Database | `migrations/`, `src/db/` | PostgreSQL tables from `docs/API.md` | M2 |

## Data flow

Filled in at M1: step by step for the main flow, naming which component does each step.

## Trust boundaries

| Boundary | What crosses it | How it is checked |
| --- | --- | --- |
| Data source to service | daily rainfall over HTTPS | schema-validated response, missing days stored as missing, never guessed |
| Service to `index` contract | signed `submit_reading` | the contract checks the oracle is registered, the reading is fresh and not a duplicate |
| Anyone to the HTTP API | read-only requests | declared schemas, rate limits (from M2), no write routes |
| Operator to service | environment variables, oracle secret key | validated at start; the key is never logged or returned |

## State

| Where | What is stored | Who can change it |
| --- | --- | --- |
| Environment | network, RPC, contract ids, oracle key | the operator |
| PostgreSQL (M2) | raw daily rainfall, submissions, settlements, event cursor | this service's jobs only |

## External dependencies

| Dependency | Used for | What happens if it is down |
| --- | --- | --- |
| Stellar RPC (testnet) | simulation and submission of `submit_reading` and `settle` | jobs retry on the next run; nothing is lost because work is keyed by (region, period) and policy id |
| Open-Meteo or NASA POWER | daily rainfall | the fetch job retries; a season is not submitted until its days are complete |
| PostgreSQL | audit trail and job state | the service reports unhealthy and jobs pause (M2) |

## Deployment

Testnet only until the mainnet milestone. Contract ids are recorded in `deployments/testnet.json` in the contracts repo.
