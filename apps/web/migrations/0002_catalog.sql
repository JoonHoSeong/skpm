CREATE TABLE IF NOT EXISTS catalog_admins (
  username TEXT PRIMARY KEY REFERENCES users(username) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);
INSERT OR IGNORE INTO catalog_admins(username,created_at)
SELECT username,created_at FROM users
WHERE username='joonhoseong' AND created_at='2026-12-18T02:17:11.932Z';

CREATE TABLE IF NOT EXISTS catalog_objects (
  digest TEXT PRIMARY KEY,
  body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS catalog_drafts (
  key TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  rev INTEGER NOT NULL,
  status TEXT NOT NULL,
  digest TEXT NOT NULL REFERENCES catalog_objects(digest),
  original TEXT REFERENCES catalog_objects(digest),
  pending TEXT REFERENCES catalog_objects(digest),
  policy TEXT NOT NULL,
  auto_publish INTEGER NOT NULL DEFAULT 0,
  submitted INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  reason TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS drafts_owner ON catalog_drafts(owner,updated_at);
CREATE TABLE IF NOT EXISTS catalog_versions (
  key TEXT NOT NULL,
  version TEXT NOT NULL,
  digest TEXT NOT NULL REFERENCES catalog_objects(digest),
  manifest TEXT NOT NULL,
  publisher TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(key,version)
);
CREATE INDEX IF NOT EXISTS versions_digest ON catalog_versions(digest);
CREATE TABLE IF NOT EXISTS catalog_channels (
  key TEXT NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('stable','beta')),
  version TEXT NOT NULL,
  previous TEXT,
  publisher TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  active INTEGER NOT NULL,
  PRIMARY KEY(key,channel),
  FOREIGN KEY(key,version) REFERENCES catalog_versions(key,version)
);
CREATE TABLE IF NOT EXISTS catalog_publications (
  key TEXT NOT NULL, channel TEXT NOT NULL, version TEXT NOT NULL,
  previous TEXT, publisher TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY(key,channel,version),
  FOREIGN KEY(key,version) REFERENCES catalog_versions(key,version)
);
CREATE TABLE IF NOT EXISTS catalog_blocks (
  key TEXT NOT NULL, channel TEXT NOT NULL, version TEXT NOT NULL,
  PRIMARY KEY(key,channel,version)
);
CREATE TABLE IF NOT EXISTS catalog_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
  reason TEXT NOT NULL, event_time TEXT NOT NULL, rev INTEGER NOT NULL,
  detail TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_key ON catalog_events(key,id);
CREATE TABLE IF NOT EXISTS catalog_exclusions (key TEXT PRIMARY KEY, removed_at TEXT NOT NULL);
-- A failed assertion rolls back the full D1 batch, including the channel pointer.
CREATE TABLE IF NOT EXISTS catalog_guard (ok INTEGER NOT NULL CHECK(ok=1));
