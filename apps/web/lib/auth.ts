/**
 * 인증 — Turso DB 사용자 저장 + HMAC 서명 세션 쿠키
 *
 * - 비밀번호: scrypt (salt 포함)
 * - 세션: HMAC-SHA256 서명 토큰, httpOnly 쿠키 (7일) — 서버리스에서도 동작하는 stateless 방식
 * - 사용자/LLM 설정: Turso DB (로컬은 파일 DB, 프로덕션은 원격)
 * - API 키: AES-256-GCM 암호화 저장 (AUTH_SECRET 파생 키)
 */
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { ensureSchema, getDb } from "./db";
import { decrypt, encrypt } from "./secret";

const COOKIE = "skpm_session";
const SESSION_DAYS = 7;

export interface LlmConfig {
  url: string; // OpenAI 호환 베이스 URL (예: https://api.openai.com/v1)
  model: string;
  apiKey: string; // 복호화된 원본 (서버 내부 전용)
}

// ---------------------------------------------------------------
// 비밀번호 해시
// ---------------------------------------------------------------
function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString("hex");
  const key = scryptSync(pw, salt, 32).toString("hex");
  return `scrypt:${salt}:${key}`;
}

function verifyPassword(pw: string, stored: string): boolean {
  const [, salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const candidate = scryptSync(pw, salt, 32);
  const expected = Buffer.from(key, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

// ---------------------------------------------------------------
// 사용자 (DB)
// ---------------------------------------------------------------
export async function createUser(
  name: string,
  password: string
): Promise<{ ok: boolean; error?: string }> {
  if (!/^[a-zA-Z0-9_-]{3,20}$/.test(name)) {
    return { ok: false, error: "아이디는 3~20자 영문/숫자/-/_ 만 가능합니다." };
  }
  if (password.length < 8) {
    return { ok: false, error: "비밀번호는 8자 이상이어야 합니다." };
  }
  await ensureSchema();
  const db = getDb();

  const existing = await db.execute({
    sql: "SELECT username FROM users WHERE username = ?",
    args: [name],
  });
  if (existing.rows.length > 0) {
    return { ok: false, error: "이미 존재하는 아이디입니다." };
  }

  await db.execute({
    sql: "INSERT INTO users (username, pass_hash, created_at) VALUES (?, ?, ?)",
    args: [name, hashPassword(password), new Date().toISOString()],
  });
  return { ok: true };
}

export async function verifyLogin(name: string, password: string): Promise<boolean> {
  await ensureSchema();
  const res = await getDb().execute({
    sql: "SELECT pass_hash FROM users WHERE username = ?",
    args: [name],
  });
  if (res.rows.length === 0) return false;
  return verifyPassword(password, String(res.rows[0].pass_hash));
}

// ---------------------------------------------------------------
// 세션 쿠키 (stateless — DB 불필요)
// ---------------------------------------------------------------
function hmac(data: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "skpm-dev-secret-change-me")
    .update(data)
    .digest("base64url");
}

export function createSessionToken(username: string): string {
  const payload = Buffer.from(
    JSON.stringify({ u: username, exp: Date.now() + SESSION_DAYS * 86400_000 })
  ).toString("base64url");
  return `${payload}.${hmac(payload)}`;
}

export function verifySessionToken(token: string | undefined): string | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = hmac(payload);
  if (sig.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(
      Buffer.from(payload, "base64url").toString()
    ) as { u: string; exp: number };
    if (Date.now() > data.exp) return null;
    return data.u;
  } catch {
    return null;
  }
}

/** 요청의 쿠키에서 로그인 사용자명 추출 (없으면 null) */
export async function currentUsername(): Promise<string | null> {
  const store = await cookies();
  return verifySessionToken(store.get(COOKIE)?.value);
}

export const SESSION_COOKIE = COOKIE;
export const SESSION_MAX_AGE = SESSION_DAYS * 86400;

// ---------------------------------------------------------------
// 사용자별 LLM 설정 (API 키는 암호화 저장, 응답으로 노출 안 함)
// ---------------------------------------------------------------
export async function setLlmConfig(
  username: string,
  cfg: { url: string; model: string; apiKey: string }
): Promise<{ ok: boolean; error?: string }> {
  if (!/^https?:\/\/.+/.test(cfg.url)) {
    return { ok: false, error: "URL 형식이 올바르지 않습니다." };
  }
  if (!cfg.model.trim()) return { ok: false, error: "모델 이름을 입력하세요." };
  if (!cfg.apiKey.trim()) return { ok: false, error: "API 키를 입력하세요." };

  await ensureSchema();
  const db = getDb();

  const user = await db.execute({
    sql: "SELECT username FROM users WHERE username = ?",
    args: [username],
  });
  if (user.rows.length === 0) {
    return { ok: false, error: "사용자를 찾을 수 없습니다." };
  }

  await db.execute({
    sql: `INSERT INTO llm_configs (username, url, model, api_key_enc, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(username) DO UPDATE SET
            url = excluded.url,
            model = excluded.model,
            api_key_enc = excluded.api_key_enc,
            updated_at = excluded.updated_at`,
    args: [
      username,
      cfg.url.replace(/\/$/, ""),
      cfg.model.trim(),
      encrypt(cfg.apiKey.trim()),
      new Date().toISOString(),
    ],
  });
  return { ok: true };
}

export async function getLlmConfig(
  username: string
): Promise<LlmConfig | null> {
  await ensureSchema();
  const res = await getDb().execute({
    sql: "SELECT url, model, api_key_enc FROM llm_configs WHERE username = ?",
    args: [username],
  });
  if (res.rows.length === 0) return null;
  try {
    return {
      url: String(res.rows[0].url),
      model: String(res.rows[0].model),
      apiKey: decrypt(String(res.rows[0].api_key_enc)),
    };
  } catch {
    return null; // 시크릿 변경 등으로 복호화 실패
  }
}

/** 마스킹된 표시용 (마지막 4자리만) */
export function maskKey(apiKey: string): string {
  return apiKey.length <= 8 ? "****" : "****" + apiKey.slice(-4);
}

/** 로그인한 사용자의 LLM 설정 요약 (키는 마스킹, 원문 노출 없음) */
export async function getLlmSummary(
  username: string
): Promise<{ url: string; model: string; apiKeyMasked: string } | null> {
  const cfg = await getLlmConfig(username);
  if (!cfg) return null;
  return { url: cfg.url, model: cfg.model, apiKeyMasked: maskKey(cfg.apiKey) };
}
