/**
 * Turso(libSQL) 데이터베이스 클라이언트
 *
 * - 로컬 개발: TURSO_DATABASE_URL 미설정 시 파일 DB(apps/web/data/skpm-local.db) 사용
 * - 프로덕션(Vercel): TURSO_DATABASE_URL + TURSO_AUTH_TOKEN 설정 → 원격 DB
 *
 * 스키마는 첫 연결 시 CREATE TABLE IF NOT EXISTS로 자동 생성된다.
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createClient, type Client } from "@libsql/client";

let client: Client | null = null;
let schemaReady = false;

const SCHEMA = `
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
`;

export function getDb(): Client {
  if (client) return client;

  const url = process.env.TURSO_DATABASE_URL ?? "file:./data/skpm-local.db";
  if (url.startsWith("file:")) {
    // 로컬 파일 DB면 디렉터리 확보
    mkdirSync(dirname(url.replace(/^file:/, "")), { recursive: true });
  }
  const authToken = process.env.TURSO_AUTH_TOKEN;
  client = createClient({ url, ...(authToken ? { authToken } : {}) });
  return client;
}

/** 테이블 생성 (콜드스타트마다 1회, 멱등) */
export async function ensureSchema(): Promise<void> {
  if (schemaReady) return;
  await getDb().executeMultiple(SCHEMA);
  schemaReady = true;
}
