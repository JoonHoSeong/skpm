"use client";

import { useEffect, useState } from "react";
import { detectAI, getAISession, type AIStatus } from "@/lib/ai";

/**
 * Chrome 내장 AI (Prompt API / Gemini Nano) 연동 + 개인 LLM 스트리밍 검색
 *
 * 우선순위:
 *   1. 서버에 등록한 개인 LLM (SSE 스트리밍 — 실시간 표시)
 *   2. Chrome 내장 AI (로컬)
 * 둘 다 없으면 상태별 진단 가이드 표시.
 */
export function AISearch({ onKeywords }: { onKeywords: (keywords: string[]) => void }) {
  const [status, setStatus] = useState<AIStatus>("checking");
  const [nl, setNl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [streamText, setStreamText] = useState<string | null>(null); // 스트리밍 중 원문
  const [keywords, setKeywords] = useState<string[]>([]); // 적용 중인 AI 키워드
  const [serverLlm, setServerLlm] = useState<{ model: string; url: string } | null>(null);

  useEffect(() => {
    detectAI().then(setStatus);
    // 로그인 + 등록된 LLM 여부 확인
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d: { loggedIn?: boolean; llm?: { model: string; url: string } | null }) => {
        if (d.loggedIn && d.llm) setServerLlm({ model: d.llm.model, url: d.llm.url });
      })
      .catch(() => {});
  }, []);

  function retry() {
    setStatus("checking");
    detectAI().then(setStatus);
  }

  async function run() {
    if (!nl.trim() || busy) return;
    setBusy(true);
    setError(null);
    setStreamText(null);

    try {
      // ---- 1순위: 서버에 등록한 개인 LLM (SSE 스트리밍) ----
      const server = await fetch("/api/ai/keywords", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: nl.trim() }),
      });

      const contentType = server.headers.get("content-type") ?? "";
      if (server.ok && contentType.includes("text/event-stream")) {
        const reader = server.body!.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        let acc = "";
        let done = false;

        while (!done) {
          const { done: rd, value } = await reader.read();
          if (rd) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() ?? "";
          for (const line of lines) {
            const t = line.trim();
            if (!t.startsWith("data:")) continue;
            try {
              const ev = JSON.parse(t.slice(5).trim()) as {
                type: string;
                text?: string;
                keywords?: string[];
                message?: string;
              };
              if (ev.type === "delta" && ev.text) {
                acc += ev.text;
                setStreamText(acc);
              } else if (ev.type === "done" && ev.keywords) {
                setKeywords(ev.keywords);
                onKeywords(ev.keywords);
                setStreamText(null);
                done = true;
              } else if (ev.type === "error") {
                setError(ev.message ?? "AI 처리 실패");
                setStreamText(null);
                done = true;
              }
            } catch {
              // 청크 파싱 실패 무시
            }
          }
        }
        return;
      }

      if (server.status === 401 || server.status === 502) {
        const data = (await server.json().catch(() => ({}))) as { error?: string };
        setError(
          `${data.error ?? "서버 LLM 오류"} — Chrome 내장 AI로 대체 검색합니다. (등록한 LLM을 쓰려면 ⚙️ 설정 확인)`
        );
      }

      // ---- 2순위: Chrome 내장 AI (로컬) ----
      const session = await getAISession();
      if (!session) throw new Error("no session");
      const res = await session.prompt(nl.trim());
      const json = res.slice(res.indexOf("{"), res.lastIndexOf("}") + 1);
      const parsed = JSON.parse(json) as { keywords?: string[] };
      const kws = (parsed.keywords ?? [])
        .map((k) => String(k).toLowerCase().trim())
        .filter(Boolean);
      if (kws.length === 0) throw new Error("empty");
      setKeywords(kws);
      onKeywords(kws);
    } catch {
      setError("AI 응답을 해석하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  function clearKeywords() {
    setKeywords([]);
    onKeywords([]);
  }

  /** 상태별 진단 안내 박스 */
  function guidance() {
    const retryBtn = (
      <button
        onClick={retry}
        className="mt-2 rounded border border-amber-400 px-2 py-0.5 text-[10px] text-amber-700 transition hover:bg-amber-100 dark:border-amber-700 dark:text-amber-400 dark:hover:bg-amber-950"
      >
        다시 확인
      </button>
    );

    switch (status) {
      case "not-chrome":
        return (
          <>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
              ⚠️ 현재 브라우저에서는 Chrome 내장 AI를 사용할 수 없습니다.{" "}
              <b>⚙️ 설정에서 개인 LLM을 등록</b>하면 브라우저와 무관하게 AI 검색을 쓸 수
              있습니다.
            </p>
            {retryBtn}
          </>
        );
      case "old-chrome":
        return (
          <>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
              ⚠️ Chrome 버전이 낮습니다 (필요: <b>138+</b>). 업데이트하거나 ⚙️ 설정에서 개인
              LLM을 등록해 주세요.
            </p>
            {retryBtn}
          </>
        );
      case "flag-off":
        return (
          <>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
              ⚠️ Chrome 내장 AI가 <b>설정에서 꺼져</b> 있습니다:
            </p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-[11px] leading-relaxed text-amber-700 dark:text-amber-400">
              <li>
                <code className="mono rounded bg-amber-100 px-1 dark:bg-amber-950">
                  chrome://flags/#prompt-api-for-gemini-nano
                </code>{" "}
                → <b>Enabled</b>
                <CopyFlagBtn text="chrome://flags/#prompt-api-for-gemini-nano" />
              </li>
              <li>
                <code className="mono rounded bg-amber-100 px-1 dark:bg-amber-950">
                  chrome://flags/#optimization-guide-on-device-model
                </code>{" "}
                → <b>Enabled BypassPerfRequirement</b>
              </li>
              <li>Relaunch 후 복귀</li>
            </ol>
            <p className="mt-1 text-[11px] text-violet-700 dark:text-violet-300">
              또는 ⚙️ 설정에서 개인 LLM을 등록하면 이 과정 없이 바로 사용할 수 있습니다.
            </p>
            {retryBtn}
          </>
        );
      case "downloadable":
        return (
          <>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
              API는 켜져 있지만 <b>AI 모델 다운로드</b>가 필요합니다:{" "}
              <code className="mono rounded bg-amber-100 px-1 dark:bg-amber-950">
                chrome://components
              </code>{" "}
              → “Optimization Guide On Device Model” → 다운로드
            </p>
            {retryBtn}
          </>
        );
      case "downloading":
        return (
          <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">
            ⏳ AI 모델을 다운로드하는 중입니다.
          </p>
        );
      case "insecure":
        return (
          <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">
            ⚠️ 내장 AI는 보안 연결(https 또는 localhost)에서만 동작합니다.
          </p>
        );
      default:
        return null;
    }
  }

  return (
    <div className="mb-2 rounded-lg border border-violet-300 bg-violet-50 p-3 dark:border-violet-900 dark:bg-violet-950/40">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm">✨</span>
        <span className="text-xs font-semibold text-violet-900 dark:text-violet-200">AI 검색</span>
        {serverLlm ? (
          <span
            className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
            title={`${serverLlm.url} · ${serverLlm.model}`}
          >
            🟢 등록된 LLM 사용 중 · {serverLlm.model}
          </span>
        ) : status === "available" ? (
          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-300">
            🔵 Chrome 내장 AI 사용 중{" "}
            <a href="/settings" className="underline">
              개인 LLM 등록하기 →
            </a>
          </span>
        ) : (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950 dark:text-amber-400">
            🟡 Chrome 내장 AI 사용 불가{" "}
            <a href="/settings" className="underline">
              개인 LLM 등록하기 →
            </a>
          </span>
        )}
      </div>

      {status === "checking" && (
        <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">AI 상태 확인 중…</p>
      )}

      {guidance()}

      {(serverLlm !== null ||
        status === "available" ||
        status === "downloadable" ||
        status === "not-chrome" ||
        status === "flag-off") && (
        <div className="mt-2 flex gap-2">
          <input
            value={nl}
            onChange={(e) => setNl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && run()}
            placeholder="예: PDF 다루는 스킬 찾아줘 / 코드 리뷰 잘하는 에이전트용"
            className="flex-1 rounded-md border border-violet-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-violet-500 dark:border-violet-800 dark:bg-zinc-900"
          />
          <button
            onClick={run}
            disabled={busy}
            className="shrink-0 rounded-md bg-violet-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-violet-700 disabled:opacity-50"
          >
            {busy ? "AI 처리 중…" : "AI 검색"}
          </button>
        </div>
      )}

      {/* 스트리밍 중 실시간 출력 */}
      {streamText !== null && (
        <div className="mono mt-2 max-h-16 overflow-y-auto rounded-md bg-zinc-950 p-2 text-[11px] leading-relaxed text-emerald-400">
          {streamText}
          <span className="animate-pulse">▌</span>
        </div>
      )}

      {/* 적용된 AI 키워드 칩 */}
      {keywords.length > 0 && (
        <div className="mt-2 rounded-md bg-white p-2 dark:bg-zinc-900">
          <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
            AI가 추출한 검색 키워드 — 아래 키워드 중 <b>하나라도 포함된</b> 스킬을 표시합니다:
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {keywords.map((k) => (
              <span
                key={k}
                className="mono rounded-full bg-violet-600 px-2 py-0.5 text-[10px] text-white"
              >
                {k}
              </span>
            ))}
            <button
              onClick={clearKeywords}
              className="mono rounded-full border border-zinc-300 px-2 py-0.5 text-[10px] text-zinc-500 transition hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800"
            >
              ✕ 키워드 지우기
            </button>
          </div>
        </div>
      )}

      {error && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

/** chrome://flags 주소 복사 버튼 */
function CopyFlagBtn({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="mono ml-1 rounded border border-amber-400 px-1 py-0.5 text-[9px] text-amber-700 transition hover:bg-amber-100 dark:border-amber-700 dark:text-amber-400"
    >
      {copied ? "복사됨" : "주소 복사"}
    </button>
  );
}
