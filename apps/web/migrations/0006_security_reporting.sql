-- Migration: 0006_security_reporting.sql
-- Purpose: Schema for security reporting, continuous monitoring, and automated vulnerability triage

-- 1. Security Reports: Community vulnerability reports
CREATE TABLE IF NOT EXISTS security_reports (
  report_id TEXT PRIMARY KEY,
  package_key TEXT NOT NULL, -- format: source:kind:id
  reporter TEXT NOT NULL,    -- username or anonymous IP hash
  severity TEXT NOT NULL CHECK(severity IN ('critical', 'high', 'medium', 'low', 'info')),
  category TEXT NOT NULL CHECK(category IN ('malware', 'exfiltration', 'jailbreak', 'unpinned', 'obfuscation', 'other')),
  evidence TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'investigating', 'resolved_blocked', 'resolved_dismissed', 'auto_blocked')),
  resolution_note TEXT,
  resolved_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_security_reports_pkg ON security_reports(package_key);
CREATE INDEX IF NOT EXISTS idx_security_reports_status ON security_reports(status);

-- 2. Security Patterns: Pattern database for known threats & zero-day heuristics
CREATE TABLE IF NOT EXISTS security_patterns (
  pattern_id TEXT PRIMARY KEY,
  severity TEXT NOT NULL CHECK(severity IN ('high', 'medium', 'low')),
  regex_pattern TEXT NOT NULL,
  description TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'builtin', -- 'builtin', 'community_learned', 'admin'
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'deprecated', 'candidate')),
  created_at TEXT NOT NULL
);

-- 3. Security Audits: Log of automated continuous monitoring scans
CREATE TABLE IF NOT EXISTS security_audits (
  audit_id TEXT PRIMARY KEY,
  run_id TEXT,
  trigger_type TEXT NOT NULL CHECK(trigger_type IN ('cron', 'webhook', 'manual', 'diff')),
  scanned_count INTEGER NOT NULL,
  blocked_count INTEGER NOT NULL,
  review_count INTEGER NOT NULL,
  findings_summary TEXT NOT NULL, -- JSON
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_security_audits_started ON security_audits(started_at DESC);
