# CropVane: product requirements

Copied from the CropVane project plan on 2026-11-28. When this file and the code disagree about what the product should do, this file wins and the code is the bug; when this file is wrong, change it in its own pull request first.

## Summary

Smallholder farmers buy a season's cover against drought or excess rain in USDC. The policy pays out automatically when an agreed rainfall index for their area crosses a trigger, with no claim to file and no assessor visit. Liquidity providers fund the pool and earn the premiums.

## Users and the problem

- **Farmer:** cannot afford traditional crop insurance, where claims need an assessor and take months. Wants a small premium and fast, automatic payout.
- **Liquidity provider:** deposits USDC into the risk pool to earn premiums, accepting payout risk.
- **Product admin:** defines products (region, season dates, trigger levels, premium) and registers oracles.

## Scope

In v1:
- Products with a rainfall index per region and season: a drought trigger (cumulative rainfall below X mm) and a flood trigger (above Y mm), each with a payout percentage.
- Buying a policy, pool deposits and withdrawals, oracle readings with a quorum, automatic settlement after the season ends.

Not in v1:
- Yield-based or satellite-imagery triggers, fiat on/off-ramp inside the app (link to a SEP-24 anchor instead), secondary trading of policies.

## Milestones

| | Deliverable | Acceptance criteria |
| --- | --- | --- |
| M0 | Bootstrap | All three repos created per `docs/04-repo-bootstrap.md`; CI green on empty skeletons; SPEC.md lists every function above. |
| M1 | Contracts on testnet | `index`, `pool`, `policy` implemented with full tests (every error path, auth tests, balance conservation); deployed by script; a scripted end-to-end test on testnet: deposit, buy, two oracle readings, settle, payout received. |
| M2 | Oracle adapter | Two adapters submit real readings for 3 regions on testnet; median and staleness logic verified against recorded data; keeper settles ended policies automatically. |
| M3 | Web app | Farmer and LP flows work with Freighter and one other wallet; admin page creates a product; e2e tests for buy and deposit. |
| M4 | Wave-ready | 20+ issues written per the template; THREAT_MODEL.md drafted (oracle manipulation, pool insolvency, admin key); a demo walk-through recorded with `npm run demo` in cropvane-web. |
| M5 | Mainnet candidate | External review findings fixed; admin is a multisig; human sign-off. |

## Risks and open questions

- Selling insurance is regulated in most countries. Before any mainnet launch the owner needs legal advice; v1 is a testnet demonstration.
- Oracle data quality decides everything. Two independent sources and a median are the minimum.
- Basis risk: a farmer can lose a crop without the index triggering. The UI must say this plainly before purchase.

## Repos

| Repo | What it is |
| --- | --- |
| [`cropvane-contracts`](https://github.com/cropvane/cropvane-contracts) | Soroban smart contracts (Rust) |
| [`cropvane-oracle-adapter`](https://github.com/cropvane/cropvane-oracle-adapter) | TypeScript service (Fastify, PostgreSQL) |
| [`cropvane-web`](https://github.com/cropvane/cropvane-web) | Web front end (Next.js, TypeScript) |
