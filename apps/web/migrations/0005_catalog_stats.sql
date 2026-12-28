-- Migration: 0005_catalog_stats.sql
-- Purpose: Add catalog_stats table for tracking download counts and GitHub stars

CREATE TABLE IF NOT EXISTS catalog_stats (
  key TEXT PRIMARY KEY,  -- format: source:kind:id
  download_count INTEGER DEFAULT 0,
  github_stars INTEGER DEFAULT 0,
  last_downloaded_at TEXT,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_catalog_stats_downloads ON catalog_stats(download_count DESC);
CREATE INDEX IF NOT EXISTS idx_catalog_stats_stars ON catalog_stats(github_stars DESC);

-- Trigger to update updated_at on modification
CREATE TRIGGER IF NOT EXISTS update_catalog_stats_updated_at 
AFTER UPDATE ON catalog_stats
FOR EACH ROW
BEGIN
  UPDATE catalog_stats SET updated_at = CURRENT_TIMESTAMP WHERE key = OLD.key;
END;