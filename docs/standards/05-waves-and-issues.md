# Running a repo in Drips Wave

How maintainers prepare a repo for Wave and keep contributors productive. Read the official Terms & Rules at `https://docs.drips.network/wave` before applying; they override anything here.

## Before applying

- Milestone M1 of the project is merged: contracts (or the core service) work on testnet, with tests and CI green.
- README quick start works from a clean clone.
- `CONTRIBUTING.md` explains how to pick and claim an issue.
- At least 15 open issues written with the template below, spread across complexity levels.
- One real person is the maintainer, and is reachable during the wave week. One person, one GitHub account: Drips treats several accounts run by the same person as abuse, and that can get every project involved removed.

## The issue template

Every issue uses this structure. The fixed "where" and "acceptance" sections are what lets a contributor finish without back-and-forth, and lets a reviewer say yes or no quickly.

```markdown
### Summary
One or two sentences: what changes and why it matters to users.

### Where the change goes
- Editable: `contracts/policy/src/lib.rs`, `contracts/policy/src/test.rs`
- Reference only: `SPEC.md` (section "Policy"), `crates/types/src/lib.rs`

### What needs to be done
1. ...
2. ...

### Acceptance criteria
- [ ] Behaviour that can be checked, one per line
- [ ] A test that fails without the change
- [ ] `cargo test` and `cargo clippy --all-targets -- -D warnings` pass

### How to test
    cargo test -p policy

### Notes
Links, edge cases, decisions already made.
```

Rules:

- One issue, one pull request, one reviewable change. Split anything bigger.
- Name exact files. "Somewhere in the backend" produces pull requests that touch everything.
- Acceptance criteria are testable statements, not tasks ("rejects a reading older than 1 hour with `StaleReading`", not "handle stale readings").
- Never ask for something the editable files cannot deliver. If a test-only issue needs a source change, either list the source file as editable or split the work into two issues.

## Complexity points

| Points | Typical scope |
| --- | --- |
| 100 | A focused change in one file: a test case, a validation, a doc section, a UI fix. Under a few hours for someone new to the repo. |
| 150 | A feature slice across two or three files with tests: a new view function, an API route, a new screen state. |
| 200 | A complete feature with spec change, implementation, tests and docs; or a hard bug. |

Assign points honestly. Inflated points drain the repo's 25,000 allowance and the owner's 75,000, and reviewers notice.

## During a wave

- Assign each issue to one contributor at a time; unassign after 48 hours without a draft PR.
- Review within 24 hours. Request changes with specific, actionable comments.
- Merge only when CI is green and every acceptance criterion is met. Close the issue as completed (Drips credits points from completed issues).
- If an issue turns out to be wrong or impossible, say so on the issue and close it as not planned; do not leave contributors stuck.

## Keeping the backlog healthy

- After each milestone, write the next milestone's issues from its acceptance criteria.
- Keep roughly a third of open issues at 100 points so newcomers have a way in.
- Retire stale issues each month.
