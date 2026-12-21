"use client";

import { useEffect, useState } from "react";
import { detectAI, getAISession, type AIStatus } from "@/lib/ai";
import { useI18n } from "@/lib/i18n";

/**
 * Chrome 내장 AI (Prompt API / Gemini Nano) 연동 + 개인 LLM 스트리밍 검색
 *
 * 우선순위:
 *   1. 서버에 등록한 개인 LLM (SSE 스트리밍 — 실시간 표시)
 *   2. Chrome 내장 AI (로컬)
 * 둘 다 없으면 상태별 진단 가이드 표시.
 */
export function AISearch({ onKeywords }: { onKeywords: (keywords: string[]) => void }) {
  const { t: tr, locale } = useI18n();
  const [status, setStatus] = useState<AIStatus>("checking");
  const [nl, setNl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [streamText, setStreamText] = useState<string | null>(null); // 스트리밍 중 원문
  const [keywords, setKeywords] = useState<string[]>([]); // 적용 중인 AI 키워드
  const [reason, setReason] = useState<string | null>(null); // AI 선택 이유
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
        body: JSON.stringify({ query: nl.trim(), lang: locale }),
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
                reason?: string;
                message?: string;
              };
              if (ev.type === "delta" && ev.text) {
                acc += ev.text;
                setStreamText(acc);
              } else if (ev.type === "done" && ev.keywords) {
                setKeywords(ev.keywords);
                setReason(ev.reason ?? null);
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

      let serverError: string | null = null;
      if (server.status === 401) {
        serverError = tr("ai.needLogin");
        setError(serverError);
      } else if (server.status === 502) {
        const data = (await server.json().catch(() => ({}))) as { error?: string };
        serverError = data.error ?? "등록한 LLM 엔드포인트에 연결하지 못했습니다.";
        setError(serverError);
      }

      // ---- 2순위: Chrome 내장 AI (로컬) ----
      const session = await getAISession();
      if (!session) {
        if (serverError) return;
        throw new Error("no session");
      }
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
      setError(tr("ai.errorParse"));
    } finally {
      setBusy(false);
    }
  }

  function clearKeywords() {
    setKeywords([]);
    setReason(null);
    onKeywords([]);
  }

  /** 상태별 진단 안내 박스 */
  function guidance() {
    const retryBtn = (
      <button
        onClick={retry}
        className="mt-2 rounded border border-amber-400 px-2 py-0.5 text-[10px] text-amber-700 transition hover:bg-amber-100 dark:border-amber-700 dark:text-amber-400 dark:hover:bg-amber-950"
      >
        {tr("ai.retry")}
      </button>
    );

    switch (status) {
      case "not-chrome":
        return (
          <>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
              {tr("ai.notChrome")}
            </p>
            {retryBtn}
          </>
        );
      case "old-chrome":
        return (
          <>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
              {tr("ai.oldChrome")}
            </p>
            {retryBtn}
          </>
        );
      case "flag-off":
        return (
          <>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
              {tr("ai.flagOff")}
            </p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-[11px] leading-relaxed text-amber-700 dark:text-amber-400">
              <li>
                <code className="mono rounded bg-amber-100 px-1 dark:bg-amber-950">
                  chrome://flags/#prompt-api-for-gemini-nano
                </code>{" "}
                {tr("ai.flagOff1")}
                <CopyFlagBtn text="chrome://flags/#prompt-api-for-gemini-nano" />
              </li>
              <li>
                <code className="mono rounded bg-amber-100 px-1 dark:bg-amber-950">
                  chrome://flags/#optimization-guide-on-device-model
                </code>{" "}
                {tr("ai.flagOff2")}
              </li>
              <li>{tr("ai.flagOff3")}</li>
            </ol>
            <p className="mt-1 text-[11px] text-violet-700 dark:text-violet-300">
              {tr("ai.flagOffAlt")}
            </p>
            {retryBtn}
          </>
        );
      case "downloadable":
        return (
          <>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
              {tr("ai.downloadable")}
            </p>
            {retryBtn}
          </>
        );
      case "downloading":
        return (
          <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">
            {tr("ai.downloading")}
          </p>
        );
      case "insecure":
        return (
          <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">
            {tr("ai.insecure")}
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
        <span className="text-xs font-semibold text-violet-900 dark:text-violet-200">{tr("ai.title")}</span>
        {serverLlm ? (
          <span
            className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
            title={`${serverLlm.url} · ${serverLlm.model}`}
          >
            {tr("ai.badge.llm", { model: serverLlm.model })}
          </span>
        ) : status === "available" ? (
          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-300">
            {tr("ai.badge.chrome")}{" "}
            <a href="/settings" className="underline">
              {tr("ai.register")}
            </a>
          </span>
        ) : (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950 dark:text-amber-400">
            {tr("ai.badge.none")}{" "}
            <a href="/settings" className="underline">
              {tr("ai.register")}
            </a>
          </span>
        )}
      </div>

      {status === "checking" && (
        <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">{tr("ai.checking")}</p>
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
            placeholder={tr("ai.placeholder")}
            className="flex-1 rounded-md border border-violet-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-violet-500 dark:border-violet-800 dark:bg-zinc-900"
          />
          <button
            onClick={run}
            disabled={busy}
            className="shrink-0 rounded-md bg-violet-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-violet-700 disabled:opacity-50"
          >
            {busy ? tr("ai.processing") : tr("ai.search")}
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
          {reason && (
            <p className="mb-1 border-l-2 border-violet-400 pl-2 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300">
              <span className="font-medium text-violet-700 dark:text-violet-300">{tr("ai.reason")}</span> {reason}
            </p>
          )}
          <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
            {tr("ai.keywords")}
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
              {tr("ai.clear")}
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
  const { t: tr } = useI18n();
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
      {copied ? tr("search.card.copied") : tr("ai.copyAddr")}
    </button>
  );
}
