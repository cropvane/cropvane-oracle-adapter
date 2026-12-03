# Decisions

Architecture and product decisions for this repo, newest first. Add an entry whenever a choice is made that the PRD, SPEC or standards do not already settle. Never edit an old entry; if a decision changes, add a new entry that supersedes it.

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
