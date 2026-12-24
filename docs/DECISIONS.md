# Decisions

Architecture and product decisions for this repo, newest first. Add an entry whenever a choice is made that the PRD, SPEC or standards do not already settle. Never edit an old entry; if a decision changes, add a new entry that supersedes it.

## 2026-12-24: Bounded source retries with equal-jitter backoff and capped Retry-After

- Status: accepted
- Context: Open-Meteo and NASA POWER occasionally time out or answer 429/5xx, delaying a season's fetch until the next daily tick (issue #3).
- Decision: `src/sources.ts` retries timeouts, transport errors, HTTP 429 and 5xx up to 4 attempts using equal-jitter exponential backoff (`[0.5, 1.0] * min(10s, 250ms * 2^(attempt-1))`), honours `Retry-After` (seconds or HTTP-date, capped at 60s), never retries other 4xx statuses, and logs once before rethrowing the original error on the final attempt.
- Reason: keeps retry logic self-contained with injectable `sleep`/`random`/`log` for fast deterministic tests without altering `docs/API.md` or adding dependencies.
- Consequences: transient upstream blips recover within seconds during a daily fetch run; permanent client errors still fail immediately.

## 2026-12-03: Every instance runs the keeper; one run reads at most 500 policies

- Status: accepted
- Context: `docs/API.md` says each instance runs the settlement keeper but not what happens when two do, or how long one run may take.
- Decision: both oracle instances run the keeper hourly. A policy another keeper settled first returns `AlreadySettled`, which counts as settled. One run reads at most 500 policy ids from its cursor; the next run continues.
- Reason: two keepers mean settlement does not stop when one instance is down, and `settle` is open to any account, so there is nothing to coordinate. The cap keeps a run short even with a long backlog.
- Consequences: a policy may cost two settle simulations when both keepers reach it in the same hour; only one transaction succeeds. Each keeper pays its own fees.

## 2026-12-03: Bindings come from the deprecated `--contract-id` generator

- Status: accepted
- Context: Stellar CLI 28.1 marks `stellar contract bindings typescript --contract-id` as deprecated, and the generated code imports three types as values, which Node's ES module loader rejects.
- Options: generate from the deployed contract id; generate from the wasm files in cropvane-contracts; write the calls by hand with `Contract` and `scValToNative`.
- Decision: keep generating from the deployed id with `scripts/generate-bindings.sh`, which marks those imports type-only and fails if the generator's output changes shape.
- Reason: the bindings then match exactly what is on testnet, and the generated client handles argument encoding, simulation and result decoding.
- Consequences: switch to the replacement command when a CLI release removes the flag; the script is the only place to change.

## 2026-12-03: observed_at is set 60 seconds before the sum

- Status: accepted
- Context: The first testnet submissions on 2026-12-03 were refused with `FutureReading` (index error 7). Transactions are simulated against the last closed ledger, whose timestamp trails the wall clock by a few seconds, so an `observed_at` of "now" can be in that ledger's future.
- Options: retry until the ledger catches up; read the latest ledger's close time from the RPC; back-date by a fixed margin.
- Decision: `observed_at` is the Unix time of the sum minus 60 seconds.
- Reason: one fixed margin, no extra RPC call, and far below the index's maximum reading age (7 days on testnet). A ledger closes about every 5 seconds, so 60 seconds also covers a lagging RPC node.
- Consequences: `observed_at` is a lower bound on when the sum was made, not the exact time. A host clock more than 60 seconds fast would still trip `FutureReading`; such submissions are marked failed and retried, and the log names the error.

## 2026-12-02: A season with a missing day is never submitted

- Status: accepted
- Context: `docs/API.md` left open what to do when a data source reports a day as missing: wait for it, or submit after a cutoff and mark the season incomplete.
- Options: wait until every day has a value; after a cutoff, treat missing days as 0 mm; after a cutoff, scale the total up to the full season.
- Decision: wait. The submit job skips a season until a later fetch fills every day, and `GET /readings` shows `complete: false` meanwhile.
- Reason: counting a missing day as 0 mm pushes the total towards the drought trigger, and scaling invents rain. Either way, a data gap could decide a payout. Waiting costs only time, and the other oracle's reading still counts.
- Consequences: a day that a source never fills holds that oracle's submission forever. The index then needs the other oracles to reach its quorum, or an operator steps in. Both public sources usually fill days within a week.

## 2026-12-02: The keeper finds policies by id, not from events

- Status: accepted
- Context: The first draft of `docs/API.md` found policies from `policy_bought` events. Stellar RPC keeps events for only about seven days.
- Options: read events and store every policy in a table; read policies by id with `get_policy`, since ids are sequential from 1.
- Decision: read by id, keeping one cursor, `keeper_first_open_policy`, in the `cursor` table, whose column becomes `value`.
- Reason: a keeper that was down for more than a week would never learn of policies bought meanwhile. Reading by id cannot miss one, and needs no extra table.
- Consequences: each run simulates one `get_policy` per open policy. That is fine at testnet scale; a future indexer can replace it.

## 2026-11-29: Open-Meteo and NASA POWER as the two rainfall sources

- Status: accepted
- Context: The index quorum is only meaningful if the oracles read independent data.
- Options: one paid weather API with two keys; two free public sources with different underlying data.
- Decision: `open-meteo` (Open-Meteo historical archive, ERA5-based) and `nasa-power` (NASA POWER daily point data), selected per instance with `DATA_SOURCE`.
- Reason: both are free, need no API key, cover any latitude and longitude, and come from different processing pipelines.
- Consequences: the median of two readings is their mean; disagreements between sources show up in `GET /readings` for anyone to inspect.

## 2026-11-29: Fastify 5, zod 4, vitest and typed ESLint

- Status: accepted
- Context: The standards name Fastify and schema validation; the exact libraries and lint setup were open.
- Decision: Fastify 5 with JSON-schema route definitions, zod 4 for configuration, vitest for tests, ESLint with `typescript-eslint` strict type-checked rules and zero warnings. Versions are pinned exactly in `package.json`.
- Reason: Fastify validates and serializes from schemas; zod reports every configuration problem at once; the strict lint caught a deprecated zod option during M0.
- Consequences: dependency bumps are explicit pull requests.

## 2026-11-28: Project and repo names

- Status: accepted
- Context: The first names proposed were already used on GitHub.
- Options: keep the original names; choose new names that are free.
- Decision: `cropvane` for the organization and `cropvane-oracle-adapter` for this repo.
- Reason: on 2026-11-28 no GitHub account, organization or repo used the name, and no Stellar Wave repo did.
- Consequences: re-check right before creating the organization; names can be taken at any time.
