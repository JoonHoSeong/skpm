import { NextResponse } from "next/server";
import { verifyConfig } from "@/lib/llm-check";
import { getLlmConfig, getSession, deleteLlmConfig, getLlmSummary, setLlmConfig } from "@/lib/auth";

/** 현재 LLM 설정 조회 (키 마스킹) */
export async function GET() {
  const username = (await getSession({ identityOnly: true }))?.username ?? null;
  if (!username) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  return NextResponse.json({ llm: await getLlmSummary(username) });
}

/** LLM 설정 저장 (URL/모델/API 키 — 키는 암호화 저장) */
export async function POST(req: Request) {
  const username = (await getSession({ identityOnly: true }))?.username ?? null;
  if (!username) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });

  if(req.headers.get("origin")!==new URL(req.url).origin ||
     req.headers.get("content-type")?.split(";")[0]!=="application/json"){
    return NextResponse.json({code:"input"},{status:403});
  }
  const input=await req.json().catch(()=>null);
  const code=await verifyConfig(input,()=>getLlmConfig(username),cfg=>setLlmConfig(username,cfg));
  if(code==="ok")return NextResponse.json({ok:true,code});
  if(code==="saved")return NextResponse.json({ok:true,code,llm:await getLlmSummary(username)});
  return NextResponse.json({ok:false,code},{status:code==="storage"?500:400});
}

/** 등록된 LLM 설정 삭제 */
export async function DELETE() {
  const username = (await getSession({ identityOnly: true }))?.username ?? null;
  if (!username) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  await deleteLlmConfig(username);
  return NextResponse.json({ ok: true, llm: null });
}
