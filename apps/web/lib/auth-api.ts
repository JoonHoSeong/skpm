import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  createSessionToken, verifySessionToken, refreshSessionToken, getLlmSummary, SESSION_COOKIE, SESSION_COOKIE_OPTIONS,
} from "./auth";
import { role } from "./catalog";
import { ensureSchema, getDb } from "./db";

export type Credentials = { username: string; password: string };
export type AuthUser = { username: string; role: "admin" | "user"; isAdmin: boolean };
export type AuthSession = {
  user: AuthUser;
  llmConfig: Awaited<ReturnType<typeof getLlmSummary>>;
};
export type AuthMe = { loggedIn: false } | (AuthUser & { loggedIn: true; llm: AuthSession["llmConfig"] });
const codes = { 401: "UNAUTHORIZED", 403: "FORBIDDEN", 422: "VALIDATION_ERROR" } as const;
export type AuthError = { code: typeof codes[keyof typeof codes]; error: string };

export interface AuthRoutes {
  login: { body: Credentials; response: { ok: true; username: string } };
  signup: AuthRoutes["login"];
  logout: { response: { ok: true } };
  me: { response: AuthMe };
  session: { response: AuthSession };
  refresh: { response: AuthSession };
}

export function authJson<T>(body: T, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function authError(status: keyof typeof codes, error: string) {
  return authJson<AuthError>({ code: codes[status], error }, status);
}

export async function credentials(req: Request): Promise<Credentials | null> {
  const body = await req.json().catch(() => null);
  if (typeof body?.username !== "string" || !body.username.trim() ||
      typeof body.password !== "string" || !body.password) return null;
  return { username: body.username, password: body.password };
}

export function sessionCookie<T>(response: NextResponse<T>, username: string | null) {
  return setSessionCookie(response, username ? createSessionToken(username) : null);
}

function setSessionCookie<T>(response: NextResponse<T>, token: string | null) {
  response.cookies.set(SESSION_COOKIE, token ?? "", {
    ...SESSION_COOKIE_OPTIONS,
    maxAge: token ? SESSION_COOKIE_OPTIONS.maxAge : 0,
  });
  return response;
}

export async function sessionResponse(mode: "me" | "session" | "refresh") {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const username = verifySessionToken(token);
  if (!username) {
    return mode === "me" ? authJson<AuthMe>({ loggedIn: false }) : authError(401, "로그인이 필요합니다.");
  }
  await ensureSchema();
  const db = await getDb();
  const userRole = await role(db, username).catch(async (error: unknown) => {
    // Local auth can initialize before the catalog migration.
    if (!(error instanceof Error) || !/no such table: catalog_admins/.test(error.message)) throw error;
    const exists = await db.prepare("SELECT username FROM users WHERE username=?").bind(username).first();
    return exists ? "user" as const : "guest" as const;
  });
  if (userRole === "guest") {
    return mode === "me" ? authJson<AuthMe>({ loggedIn: false }) : authError(403, "사용할 수 없는 계정입니다.");
  }
  const user: AuthUser = { username, role: userRole, isAdmin: userRole === "admin" };
  const llmConfig = await getLlmSummary(username);
  if (mode === "me") return authJson<AuthMe>({ loggedIn: true, ...user, llm: llmConfig });
  const response = authJson<AuthSession>({ user, llmConfig });
  if (mode !== "refresh") return response;
  const renewed = refreshSessionToken(token);
  return renewed ? setSessionCookie(response, renewed) : authError(401, "로그인이 필요합니다.");
}
