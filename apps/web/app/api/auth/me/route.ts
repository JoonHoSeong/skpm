import { NextResponse } from "next/server";
import { currentUsername, getLlmSummary } from "@/lib/auth";
import { role } from "@/lib/catalog";
import { getDb } from "@/lib/db";

export async function GET() {
  const username = await currentUsername();
  if (!username) return NextResponse.json({ loggedIn: false });
  const userRole = await role(await getDb(), username).catch(() => "user" as const);
  return NextResponse.json({
    loggedIn: true,
    username,
    role: userRole,
    isAdmin: userRole === "admin",
    llm: await getLlmSummary(username),
  });
}
