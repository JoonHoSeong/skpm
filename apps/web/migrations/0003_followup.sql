CREATE TABLE IF NOT EXISTS user_favorites (
  username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  package_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(username, package_key)
);

CREATE TABLE IF NOT EXISTS user_collections (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL CHECK(visibility IN ('private','team')) DEFAULT 'private',
  team_slug TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS collection_items (
  collection_id TEXT NOT NULL REFERENCES user_collections(id) ON DELETE CASCADE,
  package_key TEXT NOT NULL,
  added_at TEXT NOT NULL,
  PRIMARY KEY(collection_id, package_key)
);
CREATE INDEX IF NOT EXISTS collection_items_cid ON collection_items(collection_id);

CREATE TABLE IF NOT EXISTS teams (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS team_members (
  team_slug TEXT NOT NULL REFERENCES teams(slug) ON DELETE CASCADE,
  username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('owner','member')),
  added_at TEXT NOT NULL,
  PRIMARY KEY(team_slug, username)
);
CREATE INDEX IF NOT EXISTS team_members_user ON team_members(username);

CREATE TABLE IF NOT EXISTS team_packages (
  team_slug TEXT NOT NULL REFERENCES teams(slug) ON DELETE CASCADE,
  package_key TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  version TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  manifest TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(team_slug, package_key)
);

CREATE TABLE IF NOT EXISTS telemetry_prefs (
  username TEXT PRIMARY KEY REFERENCES users(username) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS telemetry_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  package_key TEXT,
  target TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS telemetry_events_user ON telemetry_events(username, id);
