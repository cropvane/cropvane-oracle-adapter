# Architecture standards

Every project uses the same stack and the same patterns, so a contributor who has worked in one repo can work in any other.

## Stack

| Layer | Choice | Notes |
| --- | --- | --- |
| Smart contracts | Rust + `soroban-sdk`, target `wasm32v1-none` | Pin the toolchain in `rust-toolchain.toml` and the SDK as a workspace dependency. As a reference point, `plimsoll-protocol/plimsoll-contracts` (an active Wave repo) pins Rust 1.100.0, soroban-sdk 28.0.0 and Stellar CLI 28.1.0. Use the newest stable versions at the time you bootstrap, then pin them. |
| Contract build | `stellar contract build` | soroban-sdk 28 requires the Stellar CLI to build. |
| Services (APIs, indexers, bots, oracles) | TypeScript on Node.js LTS, Fastify, PostgreSQL | `@stellar/stellar-sdk` for RPC, Horizon and transaction building. One service per repo unless the project file says otherwise. |
| Web front ends | Next.js (App Router) + TypeScript + Tailwind CSS | Wallets through Stellar Wallets Kit (`@creit.tech/stellar-wallets-kit`) so Freighter, xBull, Albedo, LOBSTR and others work without extra code. |
| Mobile | React Native with Expo + TypeScript | Only where the project file asks for a phone app. |
| CLIs and tools | Rust, `clap` for arguments | Used by project 10. |
| Networks | Testnet by default, futurenet for experimental features, mainnet only at the release milestone | Network passphrase and RPC URL always come from configuration, never hard-coded in logic. |

## Repo layout across a project

Each project is split into a few repos by deployable unit, as the most active Wave projects do (separate contracts, backend and frontend). This lets contributors with different skills pick issues without touching each other's code.

- `<project>-contracts`: a Cargo workspace with one crate per contract plus a shared `types` crate.
- `<project>-backend` (or a more specific name such as `oracle-adapter`): one TypeScript service.
- `<project>-web` (or `-app`): the user interface.

Repo names, crate names and package names are lowercase with hyphens. The exact repos for each project are listed in its project file.

## Contract patterns

These follow the conventions of well-run Wave contract repos.

### Layout

```
contracts/
  <name>/src/lib.rs      the contract
  <name>/src/test.rs     its tests
crates/types/src/lib.rs  shared types, constants, client traits for cross-contract calls
SPEC.md                  every type, function, auth rule, error and event
```

### Storage

- Admin and configuration in `instance()` storage. Everything else in `persistent()` storage, one key per record, using a `#[contracttype] enum DataKey`.
- Extend TTL on every write and on reads of existing entries, using shared constants `PERSISTENT_THRESHOLD` / `PERSISTENT_EXTEND_TO` and `INSTANCE_THRESHOLD` / `INSTANCE_EXTEND_TO` from the `types` crate. Bump instance TTL on every write.
- Never store unbounded lists on chain. Store per-item keys and, where a list is needed, a bounded index with a documented maximum (`MAX_*` constant) and a typed error when it is full.
- History lives in events, not storage.

### Authorization

- Call `addr.require_auth()` on the address whose authority is used, before any state change.
- Admin functions read the admin from instance storage and call `require_auth()` on it.
- Admin transfer takes both the current and the new admin's authorization.

### Errors

- One `#[contracterror] #[repr(u32)]` enum per contract, raised with `panic_with_error!`.
- Codes are appended, never renumbered. Each code is documented in `SPEC.md` with its cause and remedy.

### Events

- `#[contractevent]` structs with `#[topic]` fields for what indexers filter on (usually the id and the address).
- Published after the state change succeeds.
- Every event is listed in `SPEC.md`, and an event-schema snapshot test fails when an event changes without the spec changing.

### Money

- Amounts are `i128` in the asset's smallest unit (7 decimals for Stellar assets). Basis points are `u32`. Use `checked_*` arithmetic and raise a typed error on overflow.
- Tokens move through the Stellar Asset Contract via `soroban_sdk::token::TokenClient`. Contracts that hold funds keep them in their own balance and track ownership in storage.
- A contract that holds user funds has an emergency pause (admin, events `paused` / `unpaused`) that blocks new deposits but always lets users withdraw what is theirs.

### Time

- Use `env.ledger().timestamp()` for business time and `env.ledger().sequence()` for delays. Never trust a client-supplied "now".

### Cross-contract calls

- Through `#[contractclient]` traits in the `types` crate, not `contractimport!`, so contracts build independently.

### Upgrades

- Time-locked: `propose_upgrade(wasm_hash)` stores the hash and an `executable_at_ledger`; `execute_upgrade()` installs it with `env.deployer().update_current_contract(ContractExecutable::Wasm(hash))` (soroban-sdk 28; older SDKs name it `update_current_contract_wasm`) only after the delay; `cancel_upgrade()` clears it. All three are admin-only and emit events.

### Oracles

- Oracle data enters through a `submit_*` function that only a registered oracle address may call. Each reading carries a timestamp and the contract rejects readings older than a documented maximum age or from the future.
- Where money depends on a reading, require agreement from more than one oracle (a quorum count in configuration) before acting.

## Service patterns (TypeScript)

```
src/
  config.ts        reads and validates environment variables once (zod), fails fast on start
  server.ts        Fastify app, routes registered from routes/
  routes/          one file per resource; request and response schemas declared
  stellar/         RPC client, transaction builders, contract bindings
  indexer/         event ingestion (see below)
  db/              migrations and queries
test/
```

- Configuration only from environment variables, documented in `.env.example`.
- Every route declares a JSON schema for its input and output. Errors return `{ error: { code, message } }` with a stable `code`.
- Contract bindings are generated with `stellar contract bindings typescript` from the deployed contract and committed, so the service and the contract cannot drift silently.
- Transactions are built and simulated on the server only where the server signs (oracles, keepers). User transactions are built for the user's wallet to sign; the server never holds user keys.

### Indexer

- Read contract events with Stellar RPC `getEvents`, filtered by contract id and topics, storing the last processed ledger as a cursor in the database.
- Process each event idempotently (unique key: ledger, transaction hash, event index), so restarts and replays are safe.
- RPC keeps a limited event history, so the indexer must run continuously in production and backfill from the cursor on restart.

## Front-end patterns

- One `lib/stellar.ts` module owns network configuration, RPC calls and contract bindings. Components never build transactions directly.
- Every transaction flow shows four states: preparing, waiting for the wallet signature, submitted, confirmed (or failed, with the contract error translated to plain language).
- Amounts are shown with the asset code and formatted from the integer value; never parse money through floats.
- Works at phone width (about 400px) and in light and dark mode. Every interactive element is keyboard reachable and labelled.
- Text lives in one messages file per language, so translations can be added as issues.

## Stellar standards to use, not reinvent

| Need | Standard |
| --- | --- |
| Sign in with a Stellar account | SEP-10 (web authentication) |
| Collect KYC through an anchor | SEP-12 |
| Deposit or withdraw fiat through an anchor | SEP-24 (interactive) or SEP-6 |
| Cross-border payments between anchors | SEP-31 |
| Quotes for cross-asset payments | SEP-38 |
| Payment request links and QR codes | SEP-7 |
| Publish an organization's accounts, assets and contracts | SEP-1 (`stellar.toml`) |

## Decisions

When a project must choose something these standards do not cover, record it in `docs/DECISIONS.md` in that repo: date, the question, the options considered, the choice and the reason. Agents read this file before changing anything it covers.
