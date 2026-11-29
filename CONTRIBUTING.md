# Contributing to cropvane-oracle-adapter

1. Pick an open issue and ask to be assigned. One contributor per issue at a time; an issue is unassigned after 48 hours without a draft pull request.
2. Read the issue's "Where the change goes" and "Acceptance criteria". Change only the editable files it lists.
3. Branch from the default branch: `<type>/<issue-number>-<short-name>`.
4. Commit with Conventional Commits: `type(scope): description`.
5. Run the local checks:

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

6. Open a pull request with `Closes #<issue>`, what changed, and how you tested it.

Maintainers aim to review within 24 hours during Drips Wave weeks. Read [`docs/standards/05-waves-and-issues.md`](docs/standards/05-waves-and-issues.md) for how issues and complexity points work here.
