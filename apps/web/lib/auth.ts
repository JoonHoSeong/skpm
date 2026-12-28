import {providerFor, type Provider} from "./llm-providers";
/**
 * 인증 — Cloudflare D1 사용자 저장 + HMAC 서명 세션 쿠키
 *
 * - 비밀번호: Web Crypto PBKDF2 (SHA-256, 100,000회 — Workers 네이티브 하드웨어 가속)
 * - 세션: HMAC-SHA256 서명 토큰, httpOnly 쿠키 (7일) — 서버리스에서도 동작하는 stateless 방식
 * - 사용자/LLM 설정: Cloudflare D1 (로컬은 에뮬레이터, 프로덕션은 원격 D1)
 * - API 키: AES-256-GCM 암호화 저장 (AUTH_SECRET 파생 키)
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { ensureSchema, getDb } from "./db";
import { decrypt, encrypt } from "./secret";

const COOKIE = "skpm_session";
const SESSION_DAYS = 7;
const PBKDF2_ITERATIONS = 100_000;

export interface LlmConfig {
  provider?: Provider;
  url: string; // OpenAI 호환 베이스 URL (예: https://api.openai.com/v1)
  model: string;
  apiKey: string; // 복호화된 원본 (서버 내부 전용)
}

// ---------------------------------------------------------------
// 비밀번호 해시 (Web Crypto PBKDF2)
// ---------------------------------------------------------------
async function derivePbkdf2(pw: string, salt: Uint8Array<ArrayBuffer>): Promise<Buffer> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pw),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    keyMaterial,
    256
  );
  return Buffer.from(bits);
}

async function hashPassword(pw: string): Promise<string> {
  const salt = new Uint8Array(new ArrayBuffer(16));
  crypto.getRandomValues(salt);
  const derived = await derivePbkdf2(pw, salt);
  return `pbkdf2:${Buffer.from(salt).toString("hex")}:${derived.toString("hex")}`;
}

async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, keyHex] = stored.split(":");
  if (scheme !== "pbkdf2" || !saltHex || !keyHex) return false;
  const saltBuf = Buffer.from(saltHex, "hex");
  const salt = new Uint8Array(new ArrayBuffer(saltBuf.length));
  salt.set(saltBuf);
  const candidate = await derivePbkdf2(pw, salt);
  const expected = Buffer.from(keyHex, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

// ---------------------------------------------------------------
// 사용자 (D1)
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
  const db = await getDb();

  const existing = await db
    .prepare("SELECT username FROM users WHERE username = ?")
    .bind(name)
    .first<{ username: string }>();
  if (existing) {
    return { ok: false, error: "이미 존재하는 아이디입니다." };
  }

  await db
    .prepare("INSERT INTO users (username, pass_hash, created_at) VALUES (?, ?, ?)")
    .bind(name, await hashPassword(password), new Date().toISOString())
    .run();
  return { ok: true };
}

export async function verifyLogin(name: string, password: string): Promise<boolean> {
  await ensureSchema();
  const db = await getDb();
  const row = await db
    .prepare("SELECT pass_hash FROM users WHERE username = ?")
    .bind(name)
    .first<{ pass_hash: string }>();
  if (!row) return false;
  return verifyPassword(password, String(row.pass_hash));
}

// ---------------------------------------------------------------
// 세션 쿠키 (stateless — DB 불필요)
// ---------------------------------------------------------------
function hmac(data: string): string {
  if (!process.env.AUTH_SECRET && process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET is required");
  return createHmac("sha256", process.env.AUTH_SECRET || "skpm-dev-secret-change-me")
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
  if (!token || token.length > 1024 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = hmac(payload);
  if (sig.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(
      Buffer.from(payload, "base64url").toString()
    ) as { u: string; exp: number };
    if (!Number.isSafeInteger(data.exp) || Date.now() >= data.exp || typeof data.u !== "string" || !/^[A-Za-z0-9_-]{3,20}$/.test(data.u)) return null;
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
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: SESSION_MAX_AGE,
} as const;

export function refreshSessionToken(token: string | undefined): string | null {
  const username = verifySessionToken(token);
  return username ? createSessionToken(username) : null;
}

type Identity = { username: string };
type Session = Identity & { llmConfig: LlmConfig | null };

// Identity-only routes must avoid fetching and decrypting the user's API key.
export function getSession(): Promise<Session | null>;
export function getSession(options: { identityOnly: true }): Promise<Identity | null>;
export async function getSession(options?: { identityOnly: true }): Promise<Identity | Session | null> {
  const username = await currentUsername();
  if (!username) return null;
  if (options?.identityOnly) return { username };
  return { username, llmConfig: await getLlmConfig(username) };
}

// ---------------------------------------------------------------
// 사용자별 LLM 설정 (API 키는 암호화 저장, 응답으로 노출 안 함)
// ---------------------------------------------------------------
export async function setLlmConfig(
  username: string,
  cfg: LlmConfig
): Promise<{ ok: boolean; error?: string }> {
  if (!/^https?:\/\/.+/.test(cfg.url)) {
    return { ok: false, error: "URL 형식이 올바르지 않습니다." };
  }
  if (!cfg.model.trim()) return { ok: false, error: "모델 이름을 입력하세요." };
  if (!cfg.apiKey.trim()) return { ok: false, error: "API 키를 입력하세요." };

  await ensureSchema();
  const db = await getDb();

  const user = await db
    .prepare("SELECT username FROM users WHERE username = ?")
    .bind(username)
    .first<{ username: string }>();
  if (!user) {
    return { ok: false, error: "사용자를 찾을 수 없습니다." };
  }

  await db.batch([db
    .prepare(
      `INSERT INTO llm_configs (username, url, model, api_key_enc, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(username) DO UPDATE SET
         url = excluded.url,
         model = excluded.model,
         api_key_enc = excluded.api_key_enc,
         updated_at = excluded.updated_at`
    )
    .bind(
      username,
      cfg.url.replace(/\/$/, ""),
      cfg.model.trim(),
      encrypt(cfg.apiKey.trim()),
      new Date().toISOString()
    ),
    db.prepare("INSERT OR REPLACE INTO llm_providers (username,provider) VALUES (?,?)")
      .bind(username,cfg.provider??providerFor(cfg.url))
  ]);
  return { ok: true };
}

export async function getLlmConfig(
  username: string
): Promise<LlmConfig | null> {
  await ensureSchema();
  const db = await getDb();
  const row = await db
    .prepare("SELECT url, model, api_key_enc, provider FROM llm_configs LEFT JOIN llm_providers USING(username) WHERE username = ?")
    .bind(username)
    .first<{ url: string; model: string; api_key_enc: string; provider: Provider|null }>();
  if (!row) return null;
  try {
    return {
      provider: row.provider??providerFor(row.url),
      url: String(row.url),
      model: String(row.model),
      apiKey: decrypt(String(row.api_key_enc)),
    };
  } catch {
    return null; // 시크릿 변경 등으로 복호화 실패
  }
}

export async function deleteLlmConfig(username: string): Promise<void> {
  await ensureSchema();
  const db = await getDb();
  await db.prepare("DELETE FROM llm_configs WHERE username = ?").bind(username).run();
}

/** 마스킹된 표시용 (마지막 4자리만) */
export function maskKey(apiKey: string): string {
  return apiKey.length <= 8 ? "****" : "****" + apiKey.slice(-4);
}

/** 로그인한 사용자의 LLM 설정 요약 (키는 마스킹, 원문 노출 없음) */
export async function getLlmSummary(
  username: string
): Promise<{ provider: Provider; url: string; model: string; apiKeyMasked: string } | null> {
  const cfg = await getLlmConfig(username);
  if (!cfg) return null;
  return { provider: cfg.provider??providerFor(cfg.url), url: cfg.url, model: cfg.model, apiKeyMasked: maskKey(cfg.apiKey) };
}
