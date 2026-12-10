# cropvane-oracle-adapter specification

The public surface of this service: configuration, HTTP routes, database tables, jobs and the contract calls it makes. Change this file first, in its own commit, then the code, then the tests. The **M** column says which milestone implements each part.

## What the service does

One running instance is one oracle. It:

1. Fetches daily rainfall for every configured region from one public data source and stores the raw values.
2. After a season ends, sums the season's rainfall for each (region, period) and submits it to the `index` contract, signed with its own oracle key.
3. Runs the settlement keeper: calls `policy.settle` for every policy whose season has ended and whose index is final.
4. Serves the raw inputs behind every submission, so anyone can check a reading.

Two instances with different data sources and different keys make the index quorum meaningful.

## Data sources

| `DATA_SOURCE` | Provider | Daily rainfall field | Key needed |
| --- | --- | --- | --- |
| `open-meteo` | Open-Meteo historical weather API (`archive-api.open-meteo.com/v1/archive`) | `daily.precipitation_sum` (mm) | no |
| `nasa-power` | NASA POWER daily point API (`power.larc.nasa.gov/api/temporal/daily/point`) | `PRECTOTCORR` (mm/day) | no |

Values are converted to tenths of a millimetre (`rainfall_mm_x10`, rounded to the nearest integer), the unit of the `index` contract. A day the source reports as missing is stored as missing and blocks submission for that season until a later fetch fills it; the service never submits a total with a day missing (see `docs/DECISIONS.md`). A season with a missing day shows `"complete": false` in `GET /readings`.

## Configuration

Read once at start from environment variables and validated; the service refuses to start with a clear message naming each invalid variable.

| Variable | Required | Meaning | M |
| --- | --- | --- | --- |
| `STELLAR_NETWORK` | yes | `testnet` or `mainnet` | M0 |
| `STELLAR_RPC_URL` | yes | Stellar RPC endpoint (https) | M0 |
| `STELLAR_NETWORK_PASSPHRASE` | yes | network passphrase | M0 |
| `PORT` | no, default 8080 | HTTP port | M0 |
| `LOG_LEVEL` | no, default `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` | M0 |
| `INDEX_CONTRACT_ID` | yes from M2 | `index` contract id (C...) | M2 |
| `POLICY_CONTRACT_ID` | yes from M2 | `policy` contract id (C...) | M2 |
| `DATABASE_URL` | yes from M2 | PostgreSQL connection string | M2 |
| `DATA_SOURCE` | yes from M2 | `open-meteo` or `nasa-power` | M2 |
| `ORACLE_SECRET_KEY` | yes from M2 | the oracle account's secret key (S...); never logged | M2 |
| `REGIONS_FILE` | no, default `config/regions.json` | regions and seasons to cover | M2 |
| `CORS_ORIGINS` | no, default none | comma-separated browser origins allowed to call the API, e.g. `https://app.example.org,http://localhost:3000`; https only, except http on localhost. cropvane-web calls `GET /readings` from the browser, so list its origin here | M4 |

`config/regions.json`:

```json
{
  "regions": [
    { "id": "KE_MACHAK", "name": "Machakos, Kenya", "lat": -1.52, "lon": 37.26 }
  ],
  "seasons": [
    { "region": "KE_MACHAK", "period": 202601, "start": "2026-03-01", "end": "2026-05-31" }
  ]
}
```

`id` must be a valid Soroban `Symbol` (letters, digits and `_`, at most 32 characters) because it is the `region` argument of the contract. `period` matches the product's `period`.

## HTTP routes

All responses are JSON. Errors are `{ "error": { "code": "<CODE>", "message": "<text>" } }` with these codes: `INVALID_PARAMS` (400), `NOT_FOUND` (404), `RATE_LIMITED` (429), `INTERNAL` (500). Every route declares its request and response schema.

| Route | Returns | M |
| --- | --- | --- |
| `GET /health` | `{ status: "ok" \| "degraded", version, network, regions: [{ region, last_fetch_at }] }`; `last_fetch_at` is UTC ISO-8601 or `null` if never fetched; returns HTTP 200 with `status: "degraded"` if the database is unreachable | M0 |
| `GET /regions` | configured regions and seasons | M2 |
| `GET /readings/:region/:period` | `{ region, period, source, days: [{ date, rainfall_mm_x10 }], complete, total_mm_x10, submission: { tx_hash, observed_at, status } \| null }`; `rainfall_mm_x10` is `null` for a missing day and `total_mm_x10` is `null` until `complete` | M2 |
| `GET /submissions?status=&limit=&cursor=` | `{ items: [{ region, period, rainfall_mm_x10, observed_at, tx_hash, status, error, created_at }], next_cursor }`, newest first; `status` filters, `limit` is 1 to 100 (default 20), `next_cursor` is an opaque string to pass back as `cursor`, or `null` on the last page | M2 |

`:region` must be a configured region and `:period` one of its seasons, otherwise `NOT_FOUND`. Every route except `/health` is rate limited to 120 requests a minute per client IP; over the limit the answer is `RATE_LIMITED`.

## Database (PostgreSQL, from M2)

| Table | Columns | Key |
| --- | --- | --- |
| `rainfall_daily` | `region`, `date`, `source`, `rainfall_mm_x10` (nullable for missing), `fetched_at` | (`region`, `date`, `source`) |
| `submissions` | `region`, `period`, `rainfall_mm_x10`, `observed_at`, `tx_hash`, `status` (`pending`, `confirmed`, `failed`), `error`, `created_at` | (`region`, `period`) |
| `settlements` | `policy_id`, `tx_hash`, `status`, `error`, `created_at` | `policy_id` |
| `cursor` | `name`, `value` (bigint) | `name` |

The keeper keeps one cursor, `keeper_first_open_policy`: the lowest policy id that may still be unsettled.

Migrations live in `migrations/` and run with `npm run migrate`.

## Jobs (from M2)

| Job | Schedule | What it does |
| --- | --- | --- |
| fetch | daily | fetch the previous days' rainfall for every region with an open or recently ended season; idempotent upserts |
| submit | hourly | for each season that ended, has every day's value and has no confirmed submission: sum the days, call `index.submit_reading(oracle, region, period, total, observed_at)` with `observed_at` the Unix time of the sum minus 60 seconds (see `docs/DECISIONS.md`), record the transaction |
| keeper | hourly | read policies with `policy.get_policy(id)` from the cursor upward until an id returns nothing; for each unsettled one whose product's season has ended (`policy.get_product`) and whose index is final (`index.finalized`), call `policy.settle(policy_id)`; move the cursor past the leading settled ids |

Every job is safe to run twice: submissions are keyed by (region, period) and the contract rejects duplicates with `DuplicateReading`, which the job records as already submitted.

## Contract calls

| Call | Contract | Signed by |
| --- | --- | --- |
| `submit_reading` | `index` | this instance's oracle key |
| `settle` | `policy` | this instance's oracle key (any account may settle) |
| `finalized`, `readings` | `index` | read-only simulation |
| `get_policy`, `get_product` | `policy` | read-only simulation |

Contract bindings are generated with `stellar contract bindings typescript` from the deployed contracts and committed under `src/stellar/bindings/`.
