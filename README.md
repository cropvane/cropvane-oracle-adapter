# cropvane-oracle-adapter

Part of **CropVane**. TypeScript service (Fastify, PostgreSQL).

Smallholder farmers buy a season's cover against drought or excess rain in USDC. The policy pays out automatically when an agreed rainfall index for their area crosses a trigger, with no claim to file and no assessor visit. Liquidity providers fund the pool and earn the premiums.

## Status

Milestone M0 (bootstrap) not started. See [`HANDOFF.md`](HANDOFF.md) for the current state and the next step.

## Documents

| Document | What it holds |
| --- | --- |
| [`docs/PRD.md`](docs/PRD.md) | What the product must do and for whom |
| [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) | The full project plan: every repo, milestones, starter issues |
| [`docs/API.md`](docs/API.md) | This repo's specification |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How this repo fits into CropVane |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Dated decisions |
| [`docs/standards/`](docs/standards/) | Engineering standards shared by every CropVane repo |
| [`AGENTS.md`](AGENTS.md) | Rules for anyone, human or agent, changing this repo |

## Other CropVane repos

- [`cropvane-contracts`](../cropvane-contracts) (Soroban smart contracts (Rust))
- [`cropvane-web`](../cropvane-web) (Web front end (Next.js, TypeScript))

## Quick start

Added at milestone M0. It will take a new contributor from `git clone` to a running local setup.
