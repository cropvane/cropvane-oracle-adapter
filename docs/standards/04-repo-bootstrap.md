# Bootstrapping a repo

Use this when a repo in a project file does not exist yet. Milestone M0 of every project is exactly this file, applied to each of its repos.

## Files every repo starts with

| File | Contents |
| --- | --- |
| `README.md` | One-paragraph description; status (which milestone is done); architecture diagram (mermaid); quick start from a clean clone; links to SPEC/API, CONTRIBUTING and the other repos of the project. |
| `AGENTS.md` | A copy of the top-level `AGENTS.md` rules, plus this repo's local check commands and any repo-specific rules. Agents read this first. |
| `SPEC.md` (contracts) or `docs/API.md` (services) | The public surface, written before the code. |
| `CONTRIBUTING.md` | How to pick an issue, branch naming, commit style, how to run checks, how reviews work, expected response times. |
| `SECURITY.md` | How to report a vulnerability privately; what is in scope. |
| `CODE_OF_CONDUCT.md` | Contributor Covenant. |
| `LICENSE` | Apache-2.0 unless the owner chooses otherwise. |
| `CHANGELOG.md` | Keep a Changelog format, starting with `## [Unreleased]`. |
| `HANDOFF.md` | Already present in this repo; keep its structure. Rewritten at the end of every working session; the first thing the next agent reads. |
| `docs/PRD.md` | Already present in this repo (`docs/PRD.md`), filled from the project plan. Contributors outside the blueprint folder read this. |
| `docs/ARCHITECTURE.md` | Already present in this repo: the project diagram with this repo highlighted, its components, data flow, trust boundaries, state and dependencies. |
| `docs/DECISIONS.md` | Already present in this repo. Dated decisions, newest first. |
| `.github/workflows/ci.yml` | The pipeline from `03-quality-and-ci.md`. |
| `.github/ISSUE_TEMPLATE/task.yml` | The issue template from `05-waves-and-issues.md`. |
| `.github/ISSUE_TEMPLATE/bug.yml` | Steps to reproduce, expected, actual, environment. |
| `.github/pull_request_template.md` | Linked issue (`Closes #N`), what changed, how it was tested, checklist. |
| `.editorconfig`, `.gitignore` | Standard for the language; `.gitignore` covers `target/`, `node_modules/`, `.env`, `.stellar/`. |
| `.env.example` | Services and web only: every variable, with safe placeholder values and a comment each. |

## Contracts repo skeleton

```
<project>-contracts/
  Cargo.toml                 workspace: members, shared [workspace.dependencies], release profile for wasm
  rust-toolchain.toml        pinned Rust channel, target wasm32v1-none, components rustfmt + clippy
  size-budgets.json          { "budgets": { "<crate>": <bytes> } }
  crates/types/              shared types, TTL constants, client traits
  contracts/<name>/          one crate per contract, each with lib.rs and test.rs
  tests/events/              event-schema snapshot harness
  tests/snapshots/           checked-in event schemas
  scripts/deploy-testnet.sh  builds, deploys in dependency order, writes deployments/testnet.json
  scripts/check-wasm-sizes.py
  deployments/testnet.json
  SPEC.md
```

Release profile for contracts (workspace `Cargo.toml`):

```toml
[profile.release]
opt-level = "z"
overflow-checks = true
debug = 0
strip = "symbols"
debug-assertions = false
panic = "abort"
codegen-units = 1
lto = true
```

## Service repo skeleton

```
<project>-backend/
  package.json        scripts: dev, build, start, lint, typecheck, test, migrate, bindings
  tsconfig.json       strict: true
  src/                as in 02-architecture-standards.md
  migrations/
  test/
  Dockerfile          multi-stage, non-root user
  docker-compose.yml  service + Postgres for local development
  docs/API.md
```

## Web repo skeleton

```
<project>-web/
  package.json
  app/                Next.js App Router pages
  components/
  lib/stellar.ts      the only module that talks to the network
  lib/format.ts       money and date formatting
  messages/en.json
  e2e/                Playwright tests
  public/
```

## README quick-start standard

A new contributor must be able to go from `git clone` to a running local setup with the commands in the README, without asking anyone. Test this from a fresh clone before closing M0.

## Organization-level files

If the project lives in its own GitHub organization, the organization's `.github` repo holds a profile `README.md` linking every repo of the project, and default `CONTRIBUTING.md` and `SECURITY.md`. The organization's `stellar.toml` (SEP-1), once the project has a domain, lists its contracts and accounts. Creating the organization itself is done by its human owner.
