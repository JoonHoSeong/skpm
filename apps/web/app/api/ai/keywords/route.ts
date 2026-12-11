import { NextResponse } from "next/server";
import { currentUsername, getLlmConfig } from "@/lib/auth";

/**
 * 자연어 질의 → 영어 검색 키워드 변환 (사용자가 등록한 LLM 엔드포인트)
 * 응답을 SSE 스트리밍으로 전달:
 *   data: {"type":"delta","text":"..."}   — LLM 출력 실시간
 *   data: {"type":"done","keywords":[...]} — 최종 키워드
 *   data: {"type":"error","message":"..."} — 실패
 *
 * 미로그인 401 / LLM 미설정 501 (클라이언트는 Chrome 내장 AI로 폴백) / 엔드포인트 오류 502 는
 * 기존처럼 JSON 응답.
 */
export async function POST(req: Request) {
  const username = await currentUsername();
  if (!username) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const cfg = await getLlmConfig(username);
  if (!cfg) {
    return NextResponse.json({ error: "LLM 미설정", fallback: "chrome" }, { status: 501 });
  }

  const { query } = (await req.json()) as { query?: string };
  if (!query?.trim()) {
    return NextResponse.json({ error: "질의를 입력하세요." }, { status: 400 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${cfg.url}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0,
        stream: true,
        messages: [
          {
            role: "system",
            content:
              "You convert user queries into 2-5 SHORT English search keywords (1-2 words each, lowercase) " +
              "for an AI agent skill registry. Broad terms first. " +
              'Reply ONLY with JSON: {"keywords": ["kw1", "kw2", ...]}',
          },
          { role: "user", content: query.trim() },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    return NextResponse.json(
      { error: `LLM 엔드포인트 연결 실패: ${(e as Error).message}` },
      { status: 502 }
    );
  }

  if (!upstream.ok || !upstream.body) {
    return NextResponse.json(
      { error: `LLM 응답 오류 (${upstream.status})` },
      { status: 502 }
    );
  }

  // ---- SSE 스트리밍 릴레이 ----
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const upstreamBody = upstream.body;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));

      let content = "";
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
              const j = JSON.parse(payload) as {
                choices?: { delta?: { content?: string } }[];
              };
              const delta = j.choices?.[0]?.delta?.content;
              if (delta) {
                content += delta;
                send({ type: "delta", text: delta });
              }
            } catch {
              // SSE 청크 파싱 실패 무시
            }
          }
        }

        // 스트림 종료 → 키워드 파싱
        let keywords: string[] = [];
        try {
          const json = content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1);
          const parsed = JSON.parse(json) as { keywords?: string[] };
          keywords = (parsed.keywords ?? [])
            .map((k) => String(k).toLowerCase().trim())
            .filter(Boolean)
            .slice(0, 5);
        } catch {
          // JSON 아니면 무시
        }

        if (keywords.length > 0) {
          send({ type: "done", keywords });
        } else {
          send({ type: "error", message: "AI 응답에서 키워드를 추출하지 못했습니다." });
        }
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
