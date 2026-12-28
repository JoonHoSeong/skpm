/**
 * Cloudflare D1 데이터베이스 클라이언트
 *
 * - 로컬(next dev / preview): wrangler.jsonc의 DB 바인딩을 로컬 D1 에뮬레이터로 자동 연결
 * - 프로덕션(Cloudflare Workers): Cloudflare D1 바인딩(env.DB) 사용
 *
 * 스키마는 첫 연결 시 CREATE TABLE IF NOT EXISTS로 자동 생성된다.
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
}

let schemaReady = false;

export async function getDb(): Promise<D1Database> {
  const { env } = await getCloudflareContext({ async: true });
  const db = (env as { DB?: D1Database }).DB;
  if (!db) {
    throw new Error("Cloudflare D1 바인딩(DB)이 설정되지 않았습니다.");
  }
  return db;
}

/** 테이블 생성 (콜드스타트마다 1회, 멱등) */
export async function ensureSchema(): Promise<void> {
  if (schemaReady) return;
  const db = await getDb();
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS users (
      username TEXT PRIMARY KEY,
      pass_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS llm_configs (
      username TEXT PRIMARY KEY REFERENCES users(username) ON DELETE CASCADE,
      url TEXT NOT NULL,
      model TEXT NOT NULL,
      api_key_enc TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS security_reports (
      report_id TEXT PRIMARY KEY,
      package_key TEXT NOT NULL,
      reporter TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('critical', 'high', 'medium', 'low', 'info')),
      category TEXT NOT NULL CHECK(category IN ('malware', 'exfiltration', 'jailbreak', 'unpinned', 'obfuscation', 'other')),
      evidence TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'investigating', 'resolved_blocked', 'resolved_dismissed', 'auto_blocked')),
      resolution_note TEXT,
      resolved_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_security_reports_pkg ON security_reports(package_key)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_security_reports_status ON security_reports(status)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS llm_providers (
      username TEXT PRIMARY KEY REFERENCES llm_configs(username) ON DELETE CASCADE,
      provider TEXT NOT NULL
    )`),
  ]);
  schemaReady = true;
}
