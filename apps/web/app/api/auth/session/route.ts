import { sessionResponse } from "@/lib/auth-api";

export async function GET() {
  return sessionResponse("session");
}
