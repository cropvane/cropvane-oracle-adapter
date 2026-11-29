# Quality, tests and CI

A milestone is done only when everything in this file passes for every repo it touched.

## Local checks before every pull request

### Contracts repo

```bash
cargo fmt --all --check
cargo clippy --all-targets -- -D warnings
cargo test
stellar contract build
```

### TypeScript repos

```bash
npm ci
npm run lint        # eslint, no warnings allowed
npm run typecheck   # tsc --noEmit
npm test            # vitest
npm run build
```

### Rust CLI repos

```bash
cargo fmt --all --check
cargo clippy --all-targets -- -D warnings
cargo test
```

## What the tests must cover

### Contracts

- Every public function: one success test, and one test per error it can return, asserting the exact error (`client.try_*` returning `Err(Ok(Error::X.into()))`).
- Authorization: for each state-changing function, a test that the call fails without the right signer (use `mock_auths` with a specific signer, not `mock_all_auths`, for these tests).
- Money: balances of every party before and after each transfer. A test that sums all balances proves no value was created or lost.
- Time: tests that move the ledger timestamp or sequence (`env.ledger().set_timestamp`, `set_sequence_number`) across every deadline and delay.
- Events: a snapshot test per contract that records each event's topics and data shape, so a change to an event fails until `SPEC.md` and the snapshot are updated together.
- Assets in tests: `env.register_stellar_asset_contract_v2(admin)`, taking the issuer from the returned handle.

### Services

- Unit tests for every pure function (pricing, risk scoring, payout math) with edge cases: zero, maximum, rounding.
- Route tests against an in-memory Fastify instance for every route: valid input, each validation error, each business error.
- Indexer tests feeding recorded `getEvents` responses and checking the database result, including a replay of the same events (no duplicates).

### Front ends

- Component tests for formatting money, dates and contract-error messages.
- One end-to-end test (Playwright) per main user flow, against a local mock of the contract bindings.

## CI pipelines

Each repo has `.github/workflows/ci.yml` that runs the local checks above on every pull request and on pushes to the default branch. In addition:

| Check | Where | Purpose |
| --- | --- | --- |
| Wasm size budget | contracts | A `size-budgets.json` with a byte ceiling per contract. CI builds and fails if a contract grows past its budget. Raise a budget deliberately, in the PR that needs it, with the reason. |
| Coverage report | all | Uploaded as an artifact. Contracts aim for 90% line coverage, services 80%. A drop of more than 2 points fails the PR. |
| Dependency audit | all | `cargo audit` or `npm audit --omit=dev --audit-level=high`. |
| Secret scan | all | `gitleaks` on the diff. |
| Event snapshots | contracts | Part of `cargo test`. |
| Generated bindings up to date | services, web | Regenerate bindings in CI and fail if they differ from the committed ones. |

Pin every GitHub Action to a full commit SHA, not a tag, and give workflows `permissions: contents: read` unless they need more.

## Definition of done for a milestone

1. Every acceptance criterion in the project file is met and has a test that would fail without it.
2. All local checks and CI pass.
3. `SPEC.md` or `docs/API.md` matches the code.
4. `README.md` says what works now and how to run it from a clean clone in under 10 commands.
5. `CHANGELOG.md` has an entry for the milestone.
6. Contracts are deployed to testnet by a script in `scripts/`, and their ids are written to `deployments/testnet.json`.
7. The pull request lists what was verified locally and what was left for CI.
8. The sections of `06-security-checklist.md` that apply to the change have been checked, and findings are fixed or listed.
9. For web, mobile and docs repos: the pull request includes Lighthouse numbers within the `07-performance-checklist.md` budgets, and screenshots at 400 px and 1280 px in light and dark mode.

## Security review gate

Before any mainnet deployment:

- A written threat model in `docs/THREAT_MODEL.md`: assets at risk, actors, trust assumptions (especially oracles and admins), and how each attack is prevented or limited.
- An external review by someone who did not write the contracts, with findings and fixes recorded in `docs/security-review.md`.
- Admin keys held in a multisig, not a single key.

These are human decisions. Agents prepare the documents; people sign them off.
