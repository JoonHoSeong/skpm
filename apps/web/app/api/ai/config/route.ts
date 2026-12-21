import { NextResponse } from "next/server";
import { currentUsername, deleteLlmConfig, getLlmSummary, setLlmConfig } from "@/lib/auth";

/** 현재 LLM 설정 조회 (키 마스킹) */
export async function GET() {
  const username = await currentUsername();
  if (!username) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  return NextResponse.json({ llm: await getLlmSummary(username) });
}

/** LLM 설정 저장 (URL/모델/API 키 — 키는 암호화 저장) */
export async function POST(req: Request) {
  const username = await currentUsername();
  if (!username) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });

  const { url, model, apiKey } = (await req.json()) as {
    url?: string;
    model?: string;
    apiKey?: string;
  };
  if (!url || !model || !apiKey) {
    return NextResponse.json({ error: "URL, 모델, API 키를 모두 입력하세요." }, { status: 400 });
  }
  const result = await setLlmConfig(username, { url, model, apiKey });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true, llm: await getLlmSummary(username) });
}

/** 등록된 LLM 설정 삭제 */
export async function DELETE() {
  const username = await currentUsername();
  if (!username) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  await deleteLlmConfig(username);
  return NextResponse.json({ ok: true, llm: null });
}
