# cropvane-oracle-adapter specification

The public surface of this repo. Change this file first, in its own commit, then the code, then the tests. Never renumber an error code or change an event's fields after a version is tagged.

Seeded from the CropVane project plan on 2026-11-28. Milestone M0 expands it with the exact types, storage keys and error codes; later milestones keep it in step with the code.

## Off-chain: `cropvane-oracle-adapter`

- Fetches daily rainfall for each active region from a configurable public weather data source, aggregates it per season, and submits signed readings to `index` from its own oracle key.
- Two adapters with different data sources run as separate oracles, so the quorum is meaningful.
- A settlement keeper job calls `settle` for every policy whose season has ended and whose index is final.
- Stores fetched raw data and submitted readings in Postgres for audit. Exposes `GET /readings/:region/:period` with the raw inputs.
