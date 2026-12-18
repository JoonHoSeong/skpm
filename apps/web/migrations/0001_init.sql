CREATE TABLE IF NOT EXISTS users (
  username TEXT PRIMARY KEY,
  pass_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS llm_configs (
  username TEXT PRIMARY KEY REFERENCES users(username) ON DELETE CASCADE,
  url TEXT NOT NULL,
  model TEXT NOT NULL,
  api_key_enc TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
