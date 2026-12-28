import { sessionResponse } from "@/lib/auth-api";

export async function POST() {
  return sessionResponse("refresh");
}
