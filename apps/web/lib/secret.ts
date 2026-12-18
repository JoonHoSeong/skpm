/**
 * 서버 사이드 시크릿 헬퍼 — API 키 암호화 저장용
 * AUTH_SECRET 환경변수로 암호화 키를 파생 (미설정 시 개발용 기본값 + 경고)
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function getSecret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s && process.env.NODE_ENV === "production") {
    console.warn("⚠️ AUTH_SECRET 미설정 — 개발용 기본 시크릿 사용 중. 설정하세요.");
  }
  return s ?? "skpm-dev-secret-change-me";
}

/** SHA-256 키 파생 (<1ms CPU — Cloudflare Workers 무료 10ms CPU 한도 안전) */
function deriveKey(): Buffer {
  return createHash("sha256").update(`${getSecret()}:skpm-llm-enc`).digest();
}

/** AES-256-GCM 암호화 → "iv:tag:ciphertext" (base64) */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}

export function decrypt(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split(":");
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
}
