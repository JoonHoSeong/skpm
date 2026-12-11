/**
 * 서버 사이드 인증 — 파일 기반 유저 스토어 + 서명 세션 쿠키
 *
 * - 비밀번호: scrypt (salt 포함)
 * - 세션: HMAC-SHA256 서명 토큰, httpOnly 쿠키 (7일)
 * - 유저 저장: apps/web/data/users.json (gitignore — 서버 로컬에만 존재)
 *   ⚠️ 서버리스(Vercel)에서는 파일 쓰기가 제한되므로 자체 호스팅(next start) 기준.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { dirname, join } from "node:path";
import { cookies } from "next/headers";
import { decrypt, encrypt } from "./secret";

const DATA_DIR = join(process.cwd(), "data");
const USERS_FILE = join(DATA_DIR, "users.json");
const COOKIE = "skpm_session";
const SESSION_DAYS = 7;

export interface LlmConfig {
  url: string; // OpenAI 호환 베이스 URL (예: https://api.openai.com/v1)
  model: string;
  apiKeyEnc: string; // 암호화 저장
}

export interface UserRecord {
  passHash: string;
  createdAt: string;
  llm?: LlmConfig;
}

interface UserStore {
  users: Record<string, UserRecord>;
}

// ---------------------------------------------------------------
// 유저 스토어
// ---------------------------------------------------------------
function readUsers(): UserStore {
  if (!existsSync(USERS_FILE)) return { users: {} };
  try {
    const parsed = JSON.parse(readFileSync(USERS_FILE, "utf8"));
    if (parsed?.users) return parsed as UserStore;
  } catch {
    // 손상 시 초기화
  }
  return { users: {} };
}

function writeUsers(store: UserStore): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(USERS_FILE, JSON.stringify(store, null, 2) + "\n");
}

export function getUser(name: string): UserRecord | undefined {
  return readUsers().users[name];
}

export function createUser(name: string, password: string): { ok: boolean; error?: string } {
  if (!/^[a-zA-Z0-9_-]{3,20}$/.test(name)) {
    return { ok: false, error: "아이디는 3~20자 영문/숫자/-/_ 만 가능합니다." };
  }
  if (password.length < 8) {
    return { ok: false, error: "비밀번호는 8자 이상이어야 합니다." };
  }
  const store = readUsers();
  if (store.users[name]) {
    return { ok: false, error: "이미 존재하는 아이디입니다." };
  }
  store.users[name] = { passHash: hashPassword(password), createdAt: new Date().toISOString() };
  writeUsers(store);
  return { ok: true };
}

export function verifyLogin(name: string, password: string): boolean {
  const user = getUser(name);
  if (!user) return false;
  return verifyPassword(password, user.passHash);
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
// 세션 쿠키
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
    const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as { u: string; exp: number };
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
export function setLlmConfig(
  username: string,
  cfg: { url: string; model: string; apiKey: string }
): { ok: boolean; error?: string } {
  if (!/^https?:\/\/.+/.test(cfg.url)) return { ok: false, error: "URL 형식이 올바르지 않습니다." };
  if (!cfg.model.trim()) return { ok: false, error: "모델 이름을 입력하세요." };
  if (!cfg.apiKey.trim()) return { ok: false, error: "API 키를 입력하세요." };

  const store = readUsers();
  const user = store.users[username];
  if (!user) return { ok: false, error: "사용자를 찾을 수 없습니다." };

  user.llm = {
    url: cfg.url.replace(/\/$/, ""),
    model: cfg.model.trim(),
    apiKeyEnc: encrypt(cfg.apiKey.trim()),
  };
  writeUsers(store);
  return { ok: true };
}

export function getLlmConfig(username: string): { url: string; model: string; apiKey: string } | null {
  const user = getUser(username);
  if (!user?.llm) return null;
  try {
    return {
      url: user.llm.url,
      model: user.llm.model,
      apiKey: decrypt(user.llm.apiKeyEnc),
    };
  } catch {
    return null;
  }
}

/** 마스킹된 표시용 (마지막 4자리만) */
export function maskKey(apiKey: string): string {
  return apiKey.length <= 8 ? "****" : "****" + apiKey.slice(-4);
}

/** 로그인한 사용자의 LLM 설정 요약 (키는 마스킹, 원문 노출 없음) */
export function getLlmSummary(username: string): {
  url: string;
  model: string;
  apiKeyMasked: string;
} | null {
  const user = getUser(username);
  if (!user?.llm) return null;
  try {
    const apiKey = decrypt(user.llm.apiKeyEnc);
    return { url: user.llm.url, model: user.llm.model, apiKeyMasked: maskKey(apiKey) };
  } catch {
    return null;
  }
}
