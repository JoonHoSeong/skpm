"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";

interface Msg {
  role: "user" | "assistant";
  content: string;
}

/**
 * 대화형 스킬 검색 헬퍼 AI.
 * 등록된 개인 LLM으로 여러 번 질문 주고받으며 조건을 좁히고,
 * 어시스턴트가 추천을 확정하면 KEYWORDS를 검색 필터에 자동 적용한다.
 */
export function HelpAssistant({ onKeywords }: { onKeywords: (keywords: string[]) => void }) {
  const { t: tr } = useI18n();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<string[] | null>(null);
  const [llmReady, setLlmReady] = useState<boolean | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // LLM 등록 여부만 가볍게 확인 (미설정 시 입력 비활성화)
  useEffect(() => {
    fetch("/api/auth/me")
      .then(r => r.json())
      .then((d: { loggedIn?: boolean; llm?: unknown }) => setLlmReady(Boolean(d.loggedIn && d.llm)))
      .catch(() => setLlmReady(false));
  }, []);

  function scrollToBottom() {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
    });
  }

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    const history: Msg[] = [...messages, { role: "user", content: text }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    setError(null);
    setApplied(null);
    scrollToBottom();

    try {
      const res = await fetch("/api/ai/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }),
      });

      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(res.status === 401 ? tr("ai.needLogin")
          : res.status === 501 ? tr("ai.needSetup")
          : data.error ?? tr("ai.errorParse"));
        setMessages(history); // 실패 시 사용자 메시지만 남김
        return;
      }

      const reader = res.body.getReader();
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
              type: string; text?: string; keywords?: string[]; message?: string;
            };
            if (ev.type === "delta" && ev.text) {
              acc += ev.text;
              setMessages([...history, { role: "assistant", content: acc }]);
              scrollToBottom();
            } else if (ev.type === "done") {
              // KEYWORDS 라인은 본문에서 제거하고 추천 키워드를 필터에 적용
              const clean = acc.replace(/^KEYWORDS:.*$/im, "").trim();
              setMessages([...history, { role: "assistant", content: clean }]);
              if (ev.keywords?.length) {
                setApplied(ev.keywords);
                onKeywords(ev.keywords);
              }
              done = true;
            } else if (ev.type === "error") {
              setError(ev.message ?? tr("ai.errorParse"));
              setMessages(history);
              done = true;
            }
          } catch {
            // 청크 파싱 실패 무시
          }
        }
      }
    } catch {
      setError(tr("ai.errorParse"));
      setMessages(history);
    } finally {
      setBusy(false);
      scrollToBottom();
    }
  }

  function restart() {
    setMessages([]);
    setApplied(null);
    setError(null);
  }

  const disabled = llmReady === false;

  return (
    <div className="mb-2 rounded-lg border border-sky-300 bg-sky-50 p-3 dark:border-sky-900 dark:bg-sky-950/40">
      <div className="flex items-center gap-2">
        <span className="text-sm">🤝</span>
        <span className="text-xs font-semibold text-sky-900 dark:text-sky-200">{tr("assist.title")}</span>
        {messages.length > 0 && (
          <button
            onClick={restart}
            disabled={busy}
            className="ml-auto rounded border border-sky-300 px-1.5 py-0.5 text-[10px] text-sky-700 transition hover:bg-sky-100 dark:border-sky-800 dark:text-sky-400 dark:hover:bg-sky-950"
          >
            {tr("assist.restart")}
          </button>
        )}
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-sky-800 dark:text-sky-300">{tr("assist.desc")}</p>

      {disabled && (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
          <a href="/settings" className="underline">{tr("ai.needSetup")}</a>
        </p>
      )}

      {/* 대화 내역 */}
      {messages.length > 0 && (
        <div ref={scrollRef} className="mt-2 max-h-64 space-y-1.5 overflow-y-auto pr-1">
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-2.5 py-1.5 text-[11px] leading-relaxed ${
                m.role === "user"
                  ? "bg-sky-600 text-white"
                  : "border border-sky-200 bg-white text-zinc-800 dark:border-sky-900 dark:bg-zinc-900 dark:text-zinc-200"
              }`}>
                {m.content || (busy && i === messages.length - 1 ? tr("assist.thinking") : "")}
                {busy && i === messages.length - 1 && m.content && <span className="animate-pulse">▌</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 추천 적용 알림 */}
      {applied && (
        <div className="mt-2 rounded-md bg-white p-2 dark:bg-zinc-900">
          <p className="text-[10px] text-emerald-600 dark:text-emerald-400">{tr("assist.applied")}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {applied.map(k => (
              <span key={k} className="mono rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] text-white">{k}</span>
            ))}
          </div>
        </div>
      )}

      {/* 입력 */}
      <div className="mt-2 flex gap-2">
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === "Enter" && !e.nativeEvent.isComposing && send()}
          disabled={disabled || busy}
          placeholder={tr("assist.placeholder")}
          className="flex-1 rounded-md border border-sky-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-sky-500 disabled:opacity-50 dark:border-sky-800 dark:bg-zinc-900"
        />
        <button
          onClick={send}
          disabled={disabled || busy || !input.trim()}
          className="shrink-0 rounded-md bg-sky-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-sky-700 disabled:opacity-50"
        >
          {busy ? tr("assist.thinking") : tr("assist.send")}
        </button>
      </div>

      {error && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
