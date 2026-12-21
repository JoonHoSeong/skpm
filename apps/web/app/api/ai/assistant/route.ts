import { providerFor } from "@/lib/llm-providers";
import { readDelta, requestChat, type ChatTurn } from "@/lib/llm-stream";
import { promptLang } from "@/lib/llm-lang";
import { NextResponse } from "next/server";
import { currentUsername, getLlmConfig } from "@/lib/auth";

/**
 * 대화형 스킬 검색 헬퍼 (사용자가 등록한 LLM 엔드포인트)
 * 클라이언트가 대화 히스토리를 보내면 이어서 답변을 SSE 스트리밍한다.
 * 어시스턴트가 추천을 확정하면 응답 마지막에 "KEYWORDS: k1, k2" 줄을 출력하고,
 * 서버가 이를 파싱해 done 이벤트로 전달 → 클라이언트가 검색 필터에 적용한다.
 *
 *   data: {"type":"delta","text":"..."}    — LLM 출력 실시간
 *   data: {"type":"done","keywords":[...]} — 최종 추천 키워드 (추천 확정 시에만 존재)
 *   data: {"type":"error","message":"..."} — 실패
 *
 * 상태는 서버에 저장하지 않고 요청마다 히스토리를 통째로 받는다 (stateless).
 */
const SYSTEM_PROMPT =
  "You are the Skillbrew search assistant helping a user find AI agent skills in a registry. " +
  "Ask short clarifying questions one at a time in the user's language (what task, environment, " +
  "constraints), then narrow down. Explain your reasoning as you go — why you rule options in or out. " +
  "Keep each reply under 120 words. When you are confident, give a final recommendation: " +
  "summarize why the chosen skills fit, then end with a last line exactly " +
  '"KEYWORDS: kw1, kw2, kw3" (2-5 short lowercase English keywords) that the client will use to filter the registry. ' +
  "If a CANDIDATES list is provided, after the KEYWORDS line also output a final line exactly " +
  '"PICKS: id1, id2, id3" — the 2-5 best-matching candidate IDs for the user\'s need, chosen only from the CANDIDATES list.';

const MAX_MESSAGES = 24;
const MAX_CONTENT = 4000;
const MAX_CANDIDATES = 40;
const MAX_DESC = 200;

type Candidate = { id: string; description: string };

function parseCandidates(raw: unknown): Candidate[] {
  if (!Array.isArray(raw)) return [];
  const out: Candidate[] = [];
  for (const c of raw) {
    if (!c || typeof c !== "object") continue;
    const id = String((c as Record<string, unknown>).id ?? "").trim().slice(0, 200);
    if (!id) continue;
    const description = String((c as Record<string, unknown>).description ?? "").trim().slice(0, MAX_DESC);
    if (!out.some(x => x.id === id)) out.push({ id, description });
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}

export async function POST(req: Request) {
  const username = await currentUsername();
  if (!username) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const cfg = await getLlmConfig(username);
  if (!cfg) {
    return NextResponse.json({ error: "LLM 미설정", fallback: "none" }, { status: 501 });
  }

  if (req.headers.get("origin") !== new URL(req.url).origin) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 403 });
  }

  const body = await req.json().catch(() => null) as { messages?: unknown; lang?: string; candidates?: unknown } | null;
  const raw = body?.messages;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_MESSAGES ||
      raw.some(m => !m || typeof m !== "object" ||
        ((m as Record<string, unknown>).role !== "user" && (m as Record<string, unknown>).role !== "assistant") ||
        typeof (m as Record<string, unknown>).content !== "string" ||
        ((m as Record<string, unknown>).content as string).length === 0 ||
        ((m as Record<string, unknown>).content as string).length > MAX_CONTENT)) {
    return NextResponse.json({ error: "대화 형식이 올바르지 않습니다." }, { status: 400 });
  }
  const turns = raw as ChatTurn[];
  if (turns[turns.length - 1].role !== "user") {
    return NextResponse.json({ error: "마지막 메시지는 사용자여야 합니다." }, { status: 400 });
  }

  const candidates = parseCandidates(body?.candidates);
  let upstream: Response;
  try {
    const langName = promptLang(body?.lang);
    const sys = SYSTEM_PROMPT + (langName ? ` Always reply in ${langName}.` : "") +
      (candidates.length ? "\n\nCANDIDATES (skills currently matching the user's search):\n" +
        candidates.map(c => `- ${c.id}${c.description ? ": " + c.description : ""}`).join("\n") : "");
    upstream = await requestChat(cfg, sys, turns, AbortSignal.timeout(90_000));
  } catch {
    return NextResponse.json({ error: "LLM 엔드포인트 연결 실패" }, { status: 502 });
  }

  if (!upstream.ok || !upstream.body) {
    await upstream.body?.cancel().catch(() => {});
    return NextResponse.json({ error: `LLM 응답 오류 (${upstream.status})` }, { status: 502 });
  }

  // ---- SSE 스트리밍 릴레이 ----
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const upstreamBody = upstream.body;
  const provider = providerFor(cfg.url);

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));

      let content = "";
      let reasoning = "";
      let buf = "";
      const reader = upstreamBody.getReader();

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() ?? "";

          for (const line of lines) {
            const t = line.trim();
            if (!t.startsWith("data:")) continue;
            const payload = t.slice(5).trim();
            if (payload === "[DONE]") continue;
            try {
              const delta = readDelta(provider, payload);
              if (delta.text) {
                content += delta.text;
                send({ type: "delta", text: delta.text });
              }
              if (delta.reasoning) {
                reasoning += delta.reasoning;
                send({ type: "thinking", text: delta.reasoning });
              }
            } catch (error) {
              if (!(error instanceof SyntaxError)) throw error;
            }
          }
        }

        // 스트림 종료 → 마지막 KEYWORDS: 라인 파싱 (추천 확정 신호)
        const kwLine = [...content.split("\n")]
          .reverse()
          .map(l => l.trim())
          .find(l => /^KEYWORDS:/i.test(l));
        const keywords = kwLine
          ? kwLine.slice(9)
              .split(/[,,]/)
              .map(k => k.toLowerCase().trim())
              .filter(Boolean)
              .slice(0, 5)
          : [];
        // PICKS는 후보 목록에 실제로 존재하는 ID만 남긴다 (환각 방지)
        const pickLine = [...content.split("\n")]
          .reverse()
          .map(l => l.trim())
          .find(l => /^PICKS:/i.test(l));
        const validIds = new Set(candidates.map(c => c.id));
        const picks = pickLine && candidates.length
          ? pickLine.slice(6)
              .split(/[,,]/)
              .map(k => k.trim())
              .filter(k => validIds.has(k))
              .slice(0, 6)
          : [];
        // 본문 없이 추론만 흘렀다면 추론 내용을 답변으로 승격 (빈 말풍선 방지)
        if (!content.trim() && reasoning.trim()) content = reasoning.trim();
        if (keywords.length > 0 || picks.length > 0) send({ type: "done", keywords, picks });
        else send({ type: "done" });
      } catch (e) {
        send({ type: "error", message: `스트리밍 오류: ${(e as Error).message}` });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
