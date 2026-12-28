import { createUser } from "@/lib/auth";
import { authError, authJson, credentials, sessionCookie, type AuthRoutes } from "@/lib/auth-api";

export async function POST(req: Request) {
  const input = await credentials(req);
  if (!input) return authError(422, "아이디와 비밀번호를 입력하세요.");
  const { username, password } = input;
  const result = await createUser(username, password);
  if (!result.ok) return authError(422, result.error ?? "회원가입에 실패했습니다.");
  return sessionCookie(authJson<AuthRoutes["signup"]["response"]>({ ok: true, username }), username);
}
