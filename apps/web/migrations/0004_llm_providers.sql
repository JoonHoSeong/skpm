CREATE TABLE IF NOT EXISTS llm_providers (
  username TEXT PRIMARY KEY REFERENCES llm_configs(username) ON DELETE CASCADE,
  provider TEXT NOT NULL
);
