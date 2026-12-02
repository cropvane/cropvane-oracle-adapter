-- Tables from docs/API.md ("Database"). Never edit a migration once merged;
-- add a new numbered file instead.

CREATE TABLE rainfall_daily (
  region          text        NOT NULL,
  date            date        NOT NULL,
  source          text        NOT NULL CHECK (source IN ('open-meteo', 'nasa-power')),
  -- Tenths of a millimetre; NULL marks a day the source reports as missing.
  rainfall_mm_x10 integer     CHECK (rainfall_mm_x10 >= 0),
  fetched_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (region, date, source)
);

CREATE TABLE submissions (
  region          text        NOT NULL,
  period          bigint      NOT NULL CHECK (period BETWEEN 0 AND 4294967295),
  rainfall_mm_x10 integer     NOT NULL CHECK (rainfall_mm_x10 >= 0),
  -- Unix seconds, the observed_at argument of index.submit_reading.
  observed_at     bigint      NOT NULL,
  tx_hash         text,
  status          text        NOT NULL CHECK (status IN ('pending', 'confirmed', 'failed')),
  error           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (region, period)
);

CREATE INDEX submissions_status_created ON submissions (status, created_at DESC);

CREATE TABLE settlements (
  policy_id  bigint      PRIMARY KEY CHECK (policy_id > 0),
  tx_hash    text,
  status     text        NOT NULL CHECK (status IN ('pending', 'confirmed', 'failed')),
  error      text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cursor (
  name  text   PRIMARY KEY,
  value bigint NOT NULL
);
