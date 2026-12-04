# 01. Parametric crop insurance

Working name: **CropVane**. Repos: `cropvane-contracts`, `cropvane-oracle-adapter`, `cropvane-web`.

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

## Architecture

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

## Contracts (`cropvane-contracts`)

### `index` contract: rainfall readings

| Function | Auth | Errors | Event |
| --- | --- | --- | --- |
| `__constructor(admin, quorum: u32, max_age_secs: u64)` | none | | |
| `add_oracle(oracle)` / `remove_oracle(oracle)` | admin | `OracleExists`, `OracleNotFound` | `oracle_added {oracle}` / `oracle_removed {oracle}` |
| `submit_reading(oracle, region: Symbol, period: u32, rainfall_mm_x10: u32, observed_at: u64)` | oracle | `NotOracle`, `StaleReading`, `FutureReading`, `DuplicateReading` | `reading_submitted {region, period} oracle, rainfall_mm_x10` |
| `finalized(region, period) -> Option<u32>` | view | | |

A period's value is finalized when `quorum` oracles have submitted; the finalized value is the median of their readings. Emits `reading_finalized {region, period} rainfall_mm_x10`.

### `pool` contract: liquidity

| Function | Auth | Errors | Event |
| --- | --- | --- | --- |
| `__constructor(admin, asset: Address)` | none | | |
| `deposit(provider, amount) -> shares` | provider | `InvalidAmount`, `Paused` | `deposited {provider} amount, shares` |
| `withdraw(provider, shares) -> amount` | provider | `InsufficientShares`, `InsufficientFreeLiquidity` | `withdrawn {provider} amount, shares` |
| `reserve(policy_contract, amount)` | policy contract | `NotPolicyContract`, `InsufficientFreeLiquidity` | `reserved amount` |
| `release(amount)` / `pay(to, amount)` | policy contract | `NotPolicyContract` | `released amount` / `paid {to} amount` |
| `free_liquidity()`, `total_assets()`, `shares_of(provider)` | view | | |

Shares are minted pro rata to total assets. Reserved liquidity (maximum payout of active policies) cannot be withdrawn.

### `policy` contract: products and policies

| Function | Auth | Errors | Event |
| --- | --- | --- | --- |
| `create_product(id: Symbol, region, season_start, season_end, drought_trigger_mm_x10, drought_payout_bps, flood_trigger_mm_x10, flood_payout_bps, premium_bps)` | admin | `ProductExists`, `InvalidProduct` | `product_created {id}` |
| `buy_policy(farmer, product: Symbol, sum_insured) -> policy_id: u64` | farmer | `ProductNotFound`, `SaleClosed`, `InvalidAmount`, `InsufficientFreeLiquidity` | `policy_bought {policy_id, farmer} product, sum_insured, premium` |
| `settle(policy_id)` | anyone | `PolicyNotFound`, `SeasonNotEnded`, `IndexNotFinal`, `AlreadySettled` | `policy_settled {policy_id} payout` |
| `get_policy(policy_id)`, `get_product(id)` | view | | |

Rules: sales close at `season_start`. Premium = `sum_insured * premium_bps / 10000`, paid into the pool. On purchase the pool reserves the maximum payout. On settlement, drought pays if finalized rainfall is below the drought trigger, flood pays if above the flood trigger, otherwise nothing; the unused reservation is released.

## Off-chain: `cropvane-oracle-adapter`

- Fetches daily rainfall for each active region from a configurable public weather data source, aggregates it per season, and submits signed readings to `index` from its own oracle key.
- Two adapters with different data sources run as separate oracles, so the quorum is meaningful.
- A settlement keeper job calls `settle` for every policy whose season has ended and whose index is final.
- Stores fetched raw data and submitted readings in Postgres for audit. Exposes `GET /readings/:region/:period` with the raw inputs.

## Front end: `cropvane-web`

Screens: product list with plain-language triggers ("pays 50% if season rainfall is below 300 mm"); buy flow with premium quote; my policies with live index progress against the triggers; pool page with APY estimate, deposit and withdraw; admin page for products and oracles.

## Milestones

| | Deliverable | Acceptance criteria |
| --- | --- | --- |
| M0 | Bootstrap | All three repos created per `docs/04-repo-bootstrap.md`; CI green on empty skeletons; SPEC.md lists every function above. |
| M1 | Contracts on testnet | `index`, `pool`, `policy` implemented with full tests (every error path, auth tests, balance conservation); deployed by script; a scripted end-to-end test on testnet: deposit, buy, two oracle readings, settle, payout received. |
| M2 | Oracle adapter | Two adapters submit real readings for 3 regions on testnet; median and staleness logic verified against recorded data; keeper settles ended policies automatically. |
| M3 | Web app | Farmer and LP flows work with Freighter and one other wallet; admin page creates a product; e2e tests for buy and deposit. |
| M4 | Wave-ready | 20+ issues written per the template; THREAT_MODEL.md drafted (oracle manipulation, pool insolvency, admin key); a demo walk-through recorded with `npm run demo` in cropvane-web. |
| M5 | Mainnet candidate | External review findings fixed; admin is a multisig; human sign-off. |

## Starter issues (after M1)

1. `index`: reject readings whose `observed_at` is before the period start (100).
2. `pool`: view `utilization_bps()` = reserved / total assets (100).
3. `policy`: `policies_of(farmer)` view with a bounded index (150).
4. `policy`: allow the admin to pause new sales for one product (150).
5. Oracle adapter: retry with backoff when the weather source times out (150).
6. Oracle adapter: `GET /health` with last successful fetch per region (100).
7. Web: show the index progress chart on the policy page (200).
8. Web: translate all text to French and Swahili via `messages/` (150).
9. Contracts: event snapshot tests for all three contracts (150).
10. Docs: plain-language explainer of triggers for farmers (100).

## Risks and open questions

- Selling insurance is regulated in most countries. Before any mainnet launch the owner needs legal advice; v1 is a testnet demonstration.
- Oracle data quality decides everything. Two independent sources and a median are the minimum.
- Basis risk: a farmer can lose a crop without the index triggering. The UI must say this plainly before purchase.
