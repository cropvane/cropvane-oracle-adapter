# Agent skills and tools

Optional add-ons that make coding agents better at specific parts of this work. They are installed by each developer into their own agent environment. They are **not** committed to the project repos: third-party skills change over time, and an agent follows whatever instructions they contain.

## Before installing any skill

1. Read its `SKILL.md` and any scripts it runs. A skill is instructions plus code your agent will act on.
2. Install from a tagged release or a pinned commit, not a moving branch.
3. If a skill's instructions conflict with this repo's `AGENTS.md`, the repo's `AGENTS.md` wins.

## Recommended, by repo type

| Skill or tool | Source | Licence | Use it in | What it adds |
| --- | --- | --- | --- | --- |
| frontend-design | [anthropics/skills](https://github.com/anthropics/skills), `skills/frontend-design/` | see its LICENSE.txt | web, mobile, docs | Design direction grounded in the subject: typography, palette and layout choices that avoid templated defaults. Use at the design-direction step in `08-ui-and-design.md`. |
| impeccable | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | Apache-2.0 | web, docs | Design vocabulary (`polish`, `bolder`), a `critique` scored against usability heuristics, and an `audit` for accessibility, performance, theming and responsiveness ranked P0 to P3. Install with `npx impeccable install` from the repo root, then run its `init`. Use `critique` and `audit` before closing every front-end milestone. |
| taste-skill | [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) | MIT | web, docs | Art direction with reference images and a browser check. Use for landing pages and the first design pass. |
| playwright-cli | [microsoft/playwright-cli](https://github.com/microsoft/playwright-cli) | Apache-2.0 | web, mobile (web build), docs | Token-efficient browser control for agents: open pages, click through flows, take screenshots. Install with `npm install -g @playwright/cli` and `playwright-cli install --skills`. Use for the screenshot step and to reproduce UI bugs; the repo's own tests still use `@playwright/test`. |
| ECO skills (`architect`, `review`, `recover`) | [Cyrus-11/ECO-agent-skill](https://github.com/Cyrus-11/ECO-agent-skill) | MIT | any | Planning before large changes, evidence-based review of a diff, and a structured way out of a stalled debugging loop. Young project with few users: read the skills before installing. Its `remember` skill duplicates `HANDOFF.md`; do not use it, so handoff state stays in one place. |

## Built-in practices that do the same job without a skill

If no skills are installed, agents follow these steps from this repo's own documents:

- **Plan before large changes:** read the milestone's acceptance criteria, list the files to change and the tests to add, and record any real choice in `docs/DECISIONS.md` before coding.
- **Review before a pull request:** re-read the diff against the spec and the acceptance criteria, run `06-security-checklist.md` sections relevant to the change, and list anything unverified.
- **When stuck:** after two failed attempts at the same fix, stop, write down what was tried and the exact error in `HANDOFF.md`, and either try a different approach or report the blocker.
- **Handoff:** `HANDOFF.md`, rewritten at the end of every session.

## Considered and not used

| Tool | Why not |
| --- | --- |
| [danielmiessler/LifeOS](https://github.com/danielmiessler/LifeOS) | A personal "life operating system" for individuals' goals and routines. It does not help build or review these products. |
| [img2threejs](https://github.com/img2threejs/img2threejs) | Rebuilds objects from images as Three.js 3D models. None of the ten products needs 3D models; heavy 3D would also break the mobile performance budget for users on low-end phones. |
