-- v0.3.8 Catalog Publishing Pipeline
-- Tables for build runs, run items, and artifact locations

-- Build runs: each execution of the build pipeline
CREATE TABLE IF NOT EXISTS catalog_runs (
  run_id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  catalog_hash TEXT NOT NULL,
  source_revisions TEXT NOT NULL, -- JSON: {sourceId: sha}
  total_input INTEGER NOT NULL,
  unique_keys INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('running','completed','failed','cancelled')),
  error TEXT
);
CREATE INDEX IF NOT EXISTS runs_started_at ON catalog_runs(started_at DESC);

-- Run items: each catalog item processed in a run
CREATE TABLE IF NOT EXISTS catalog_run_items (
  run_id TEXT NOT NULL,
  item_key TEXT NOT NULL, -- source:kind:id
  source TEXT NOT NULL,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  version TEXT NOT NULL,
  digest TEXT NOT NULL,
  source_revision TEXT,
  source_path TEXT,
  status TEXT NOT NULL CHECK(status IN ('published','ready','review','blocked','failed','excluded')),
  reason_code TEXT,
  eligible_targets TEXT, -- JSON array
  attempts INTEGER NOT NULL DEFAULT 1,
  definition_digest TEXT, -- SHA256 of the definition JSON
  error TEXT,
  PRIMARY KEY (run_id, item_key),
  FOREIGN KEY (run_id) REFERENCES catalog_runs(run_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS run_items_status ON catalog_run_items(status);
CREATE INDEX IF NOT EXISTS run_items_digest ON catalog_run_items(digest);

-- Artifact locations: where the artifact Definition JSON is stored (R2 or local)
CREATE TABLE IF NOT EXISTS catalog_artifact_locations (
  digest TEXT PRIMARY KEY,
  location_type TEXT NOT NULL CHECK(location_type IN ('r2','local')),
  r2_key TEXT, -- e.g., 'artifacts/sha256/<digest>.json'
  local_path TEXT, -- e.g., 'packages/registry/artifacts/sha256/<digest>.json'
  size_bytes INTEGER NOT NULL,
  uploaded_at TEXT NOT NULL,
  verified_at TEXT,
  verification_hash TEXT -- SHA256 of the stored content
);
CREATE INDEX IF NOT EXISTS artifact_locations_verified ON catalog_artifact_locations(verified_at);

-- Publishing queue: items ready to be published
CREATE TABLE IF NOT EXISTS catalog_publish_queue (
  run_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('stable','beta')),
  priority INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN ('pending','publishing','published','failed')),
  error TEXT,
  created_at TEXT NOT NULL,
  published_at TEXT,
  PRIMARY KEY (run_id, item_key, channel),
  FOREIGN KEY (run_id) REFERENCES catalog_runs(run_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS publish_queue_status ON catalog_publish_queue(status);

-- Run events: audit log for pipeline execution
CREATE TABLE IF NOT EXISTS catalog_run_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_time TEXT NOT NULL,
  detail TEXT NOT NULL, -- JSON
  FOREIGN KEY (run_id) REFERENCES catalog_runs(run_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS run_events_run ON catalog_run_events(run_id, event_time);