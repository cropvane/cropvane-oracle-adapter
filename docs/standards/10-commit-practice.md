# Commit practice

How to commit while building, so every repo has a readable, reviewable history that shows the product being built step by step.

## What recently approved Wave repos looked like

From the GitHub history of every repo in the Stellar Wave program at the date it applied (see `01-ecosystem-findings.md`):

- Repos approved in September 2026 had a median of 76 commits at application; October approvals had 102.
- Most were only days or a few weeks old. The history came from building a first working version quickly, in many small steps.
- Early-2026 approvals with 2 commits (one big "initial commit") stopped being the norm by mid-year.

A repo that has finished M0 and M1 with the batching below will naturally have a history of that size and shape. The goal is a history that is real, not a number to reach.

## What a batch is

A batch is one logical unit of work, committed once it is complete and its checks pass:

| Repo type | One batch is... |
| --- | --- |
| Contracts | one function (or a closely related pair) with its tests; one error path with its test; a storage or TTL change; an event plus its snapshot |
| Services | one route with its schema and tests; one indexer handler; one migration; one external client module with recorded-response tests |
| Web / mobile | one component with its test; one screen; one flow step; the design tokens; one language file |
| Any | a spec change (always its own commit, before the code); a docs section; a CI change; a dependency added with its first use |

Typical sizes: tens to a few hundred changed lines. One change per commit, one reason per commit.

## The loop

Repeat for every batch:

1. Make the change for one batch.
2. Run the fast checks for the repo (format, lint, the tests for the touched module).
3. Stage only the files of that batch by name (`git add path/to/file ...`, never `git add .`).
4. Commit with a Conventional Commit message that says what changed and why.
5. Continue with the next batch.

At the end of the milestone, run the full local checks once more before the pull request.

Every commit must build and pass its tests. A history where any commit can be checked out and run makes `git bisect` work and makes review possible commit by commit.

## Order of batches inside a milestone

1. `docs(spec): ...`: the spec change for the whole milestone, or one per contract or route.
2. Types, storage keys and errors (`feat(types): ...`).
3. Each function or route with its tests, simplest first (`feat(pool): deposit with share minting`).
4. Error paths and auth tests not already covered (`test(pool): withdraw rejects more than free liquidity`).
5. Events and snapshots (`feat(policy): emit policy_settled`, `test(events): snapshot policy events`).
6. Scripts and deployment (`chore(deploy): testnet deploy script writes deployments/testnet.json`).
7. Docs: README quick start, ARCHITECTURE, CHANGELOG (`docs(readme): ...`).
8. `docs(handoff): ...` last.

## Example: CropVane contracts, M1

Roughly what the history of one milestone looks like (abridged):

```
docs(spec): define index, pool and policy contracts
feat(types): shared TTL constants and Region, Period types
feat(index): add and remove oracles with admin auth
test(index): reject non-admin oracle changes
feat(index): submit_reading with freshness checks
test(index): reject stale and future readings
feat(index): finalize period at quorum using the median
test(index): median of even and odd reading counts
feat(pool): deposit mints shares pro rata
feat(pool): withdraw burns shares within free liquidity
test(pool): withdraw beyond free liquidity fails
feat(pool): reserve, release and pay for the policy contract only
feat(policy): create_product with validation
feat(policy): buy_policy charges premium and reserves max payout
feat(policy): settle pays drought and flood triggers
test(policy): settle before season end and before final index fail
test(policy): balances are conserved across a full season
test(events): snapshot all events
chore(deploy): testnet deploy script and deployments/testnet.json
test(e2e): scripted testnet season from deposit to payout
docs(readme): quick start and status after M1
docs(handoff): M1 done, next is oracle adapter M2
```

Across M0 and M1 of a project's three repos, this produces a history in the range recent approvals had, because there is that much real work to do.

## Pushing and merging

- Push the branch after every few batches once the repo has a GitHub remote and the owner has allowed pushing, so work is never only on one machine.
- Open one pull request per milestone. Merge it with a merge commit or rebase-merge, not squash, so the batch history stays on the default branch.
- Pull requests from Wave contributors are different: those are usually one issue each and may be squash-merged at the maintainer's choice.

## Do not

- Do not pad the history: no empty commits, no whitespace-only or rename-only commits made to raise the count, no splitting one change across several commits without a reason.
- Do not backdate commits or rewrite dates; GitHub shows push times anyway, and reviewers read history.
- Do not commit generated build output, lockfile churn alone, or secrets.
- Do not leave a commit that breaks the build "to fix in the next one".
- Do not rewrite history on a branch others have pulled; add a fixing commit instead.
