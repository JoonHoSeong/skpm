import { authJson, sessionCookie, type AuthRoutes } from "@/lib/auth-api";

export async function POST() {
  return sessionCookie(authJson<AuthRoutes["logout"]["response"]>({ ok: true }), null);
}
