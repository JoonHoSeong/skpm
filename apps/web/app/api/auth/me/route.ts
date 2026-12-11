import { NextResponse } from "next/server";
import { currentUsername, getLlmSummary } from "@/lib/auth";

export async function GET() {
  const username = await currentUsername();
  if (!username) return NextResponse.json({ loggedIn: false });
  return NextResponse.json({
    loggedIn: true,
    username,
    llm: await getLlmSummary(username),
  });
}
