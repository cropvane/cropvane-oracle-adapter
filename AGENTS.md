# Instructions for coding agents: cropvane-oracle-adapter

You are working on `cropvane-oracle-adapter`, part of CropVane. These rules apply to every change in this repo.

## Read before you write any code

1. This file.
2. `HANDOFF.md`: where the last session stopped and the next step.
3. `docs/PRD.md`, then this repo's spec `docs/API.md`.
4. `docs/PROJECT_PLAN.md` for the milestone you are building (its acceptance criteria are the whole scope).
5. `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`.
6. `docs/standards/02-architecture-standards.md` and `docs/standards/03-quality-and-ci.md`.

## Local checks (all must pass before a pull request)

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Until milestone M0 creates the project files, these commands will not run yet; M0 is what makes them work.

## Checklists for this repo

- `docs/standards/06-security-checklist.md`: run the sections that apply to your change before every pull request, and the full audit before a release candidate.
- `docs/standards/07-performance-checklist.md`: build within its budgets; put Lighthouse before/after numbers in any pull request that changes pages.
- `docs/standards/09-agent-skills.md`: optional agent skills for this repo type and the built-in practices to follow without them.
- `docs/standards/10-commit-practice.md`: commit in batches while building; batch order and examples.

## Source of truth inside this repo


Every repo has a `SPEC.md` (contracts repos) or `docs/API.md` (services) that defines its public surface: functions, routes, errors, events, storage keys. The order of work is always:

1. Change the spec, in its own commit.
2. Change the code to match.
3. Change or add tests that prove the spec.

Never renumber an error code or change an event's fields once a version is tagged. Append new codes and new events instead. Indexers and front ends decode them.

## How to work a milestone

1. Read the milestone's acceptance criteria in `docs/PROJECT_PLAN.md`. Those criteria are the whole scope.
2. Create a branch `m<N>-<short-name>` from the default branch.
3. Build the smallest real implementation that meets every criterion. No placeholders, no `todo!()`, no mocked logic presented as real.
4. Write tests as you go: every public contract function gets one success test and one test per error it can return.
5. Run the local checks listed in `docs/standards/03-quality-and-ci.md` for that repo type. All must pass.
6. Update `README.md` (what works now, how to run it) and `CHANGELOG.md` (one entry per milestone).
7. Open one pull request per milestone with: what was built, how to run it, what was verified locally, what is left.

Stop at the end of the milestone. Do not start the next one in the same session unless told to.

## Ending every session

Whether or not the milestone is finished, before you stop:

1. Rewrite `HANDOFF.md` from the structure already in `HANDOFF.md`: status, what you did, what is in progress, the single next step, open questions, and anything that will trip up the next person.
2. Add an entry to `docs/DECISIONS.md` for every choice you made that the PRD, SPEC or standards did not already settle.
3. Commit both with your other changes (`docs(handoff): ...`).

The next agent starts from `HANDOFF.md`, not from your conversation. Anything that only exists in your chat is lost.

## What not to create

- No conversation logs or chat transcripts in any repo. They are long, contradict themselves, and can contain secrets. Put lasting facts in `HANDOFF.md`, `docs/DECISIONS.md`, the PRD or the spec.
- No extra context files that repeat the README, PRD or handoff. One fact lives in one place.

## Commits

- Commit in batches as you build, following `docs/standards/10-commit-practice.md`: one logical unit per commit (a function with its tests, a route, a screen, a spec change), each one building and passing its tests. Never one large commit at the end of a milestone, and never padding (empty, trivial or split-for-count commits, or backdating).
- Conventional Commits: `type(scope): description`. Types: `feat`, `fix`, `test`, `docs`, `refactor`, `ci`, `chore`. Scopes are the module or contract name.
- Stage named files, never `git add .`.
- Use the git identity already configured on the machine. Do not change git config.

## Hard rules

- No secrets in the repo: no private keys, seed phrases, API keys or `.env` files. Use `.env.example` with placeholder values.
- Testnet only until `docs/PROJECT_PLAN.md`'s mainnet milestone, and that milestone needs a human sign-off and an external review.
- No new dependency without a one-line reason in the PR description. Prefer the standard library and the Stellar SDKs.
- Contracts never call `unwrap()` or `expect()` on data a caller controls. Raise the contract's typed error instead.
- Every state-changing contract function calls `require_auth()` on the address whose authority it uses, before changing state.
- Amounts are integers in the asset's smallest unit (`i128` in contracts, strings or `bigint` off-chain). Never floats.
- Personal data (names, phone numbers, health data, IDs) stays off-chain. On-chain you store hashes or opaque ids only.
- Do not copy code from another project without its licence allowing it and a note in `NOTICE`.

## When you are blocked

Stop and report: what you tried, the exact error, and what decision or access you need. Do not work around a failing test by deleting or skipping it, and do not weaken a CI check to get green.
