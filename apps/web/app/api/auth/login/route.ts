import { verifyLogin } from "@/lib/auth";
import { authError, authJson, credentials, sessionCookie, type AuthRoutes } from "@/lib/auth-api";

export async function POST(req: Request) {
  const input = await credentials(req);
  if (!input) return authError(422, "아이디와 비밀번호를 입력하세요.");
  const { username, password } = input;
  if (!(await verifyLogin(username, password))) {
    return authError(401, "아이디 또는 비밀번호가 올바르지 않습니다.");
  }
  return sessionCookie(authJson<AuthRoutes["login"]["response"]>({ ok: true, username }), username);
}
