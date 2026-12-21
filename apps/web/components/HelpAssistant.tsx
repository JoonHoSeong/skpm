"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";

interface Msg {
  role: "user" | "assistant";
  content: string;
  reasoning?: string; // 모델 추론 토큰 (회색 미리보기)
}

/**
 * 대화형 스킬 검색 헬퍼 AI — 플로팅 챗 창.
 * 우하단 런처 버튼으로 열고 닫는다. 대화로 조건을 좁히고,
 * 어시스턴트가 추천을 확정하면 적용/무시를 사용자가 결정한다.
 */
export function HelpAssistant({ onKeywords, onPick, getCandidates }: {
  onKeywords: (keywords: string[]) => void;
  onPick?: (ids: string[]) => void;
  getCandidates?: () => { id: string; description: string }[];
}) {
  const { t: tr, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rec, setRec] = useState<{ keywords: string[]; picks: string[] } | null>(null); // 적용 대기 중인 추천
  const [pickSel, setPickSel] = useState<string[]>([]); // 추천 스킬 체크 상태
  const [applied, setApplied] = useState<string[] | null>(null); // 적용 완료한 추천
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
    setMessages([...history, { role: "assistant", content: "", reasoning: "" }]);
    setInput("");
    setBusy(true);
    setError(null);
    scrollToBottom();

    try {
      const res = await fetch("/api/ai/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history, lang: locale, candidates: getCandidates?.() ?? [] }),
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
      let thought = "";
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
              type: string; text?: string; keywords?: string[]; picks?: string[]; message?: string;
            };
            if (ev.type === "delta" && ev.text) {
              acc += ev.text;
              setMessages([...history, { role: "assistant", content: acc, reasoning: thought }]);
              scrollToBottom();
            } else if (ev.type === "thinking" && ev.text) {
              thought += ev.text;
              setMessages([...history, { role: "assistant", content: acc, reasoning: thought }]);
              scrollToBottom();
            } else if (ev.type === "done") {
              // KEYWORDS/PICKS 라인은 본문에서 제거하고, 적용 여부는 사용자에게 물린다
              let clean = acc.replace(/^(KEYWORDS|PICKS):.*$/gim, "").trim();
              // 본문 없이 추론만 흘렀다면 추론을 답변으로 승격 (빈 말풍선 방지)
              if (!clean && thought.trim()) clean = thought.trim();
              setMessages([...history, { role: "assistant", content: clean }]);
              if (ev.keywords?.length || ev.picks?.length) {
                setRec({ keywords: ev.keywords ?? [], picks: ev.picks ?? [] });
                setPickSel(ev.picks ?? []);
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

  function applyPicks() {
    if (!rec || !onPick) return;
    onPick(pickSel);
    setApplied(pickSel);
    setRec(null);
  }

  function applyKeywords() {
    if (!rec) return;
    onKeywords(rec.keywords);
    setApplied(rec.keywords);
    setRec(null);
  }

  function restart() {
    setMessages([]);
    setRec(null);
    setPickSel([]);
    setApplied(null);
    setError(null);
  }

  const disabled = llmReady === false;

  return (
    <>
      {/* 런처 버튼 (창이 닫혀 있을 때만) */}
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label={tr("assist.title")}
          className="fixed bottom-5 right-5 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-sky-600 text-xl text-white shadow-lg transition hover:scale-105 hover:bg-sky-700"
        >
          🤝
        </button>
      )}

      {/* 챗 창 */}
      {open && (
        <div className="fixed bottom-5 right-5 z-50 flex h-[70vh] max-h-[560px] w-[92vw] max-w-sm flex-col overflow-hidden rounded-xl border border-sky-300 bg-white shadow-2xl dark:border-sky-900 dark:bg-zinc-900">
          {/* 헤더 */}
          <div className="flex items-center gap-2 border-b border-sky-200 bg-sky-50 px-3 py-2.5 dark:border-sky-900 dark:bg-sky-950/60">
            <span className="text-sm">🤝</span>
            <span className="text-xs font-semibold text-sky-900 dark:text-sky-200">{tr("assist.title")}</span>
            {messages.length > 0 && (
              <button
                onClick={restart}
                disabled={busy}
                className="ml-auto rounded border border-sky-300 px-1.5 py-0.5 text-[10px] text-sky-700 transition hover:bg-sky-100 disabled:opacity-50 dark:border-sky-800 dark:text-sky-400 dark:hover:bg-sky-950"
              >
                {tr("assist.restart")}
              </button>
            )}
            <button
              onClick={() => setOpen(false)}
              aria-label={tr("assist.close")}
              className={`ml-auto rounded p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 ${messages.length > 0 ? "ml-1" : ""}`}
            >
              ✕
            </button>
          </div>

          {/* 대화 내역 */}
          <div ref={scrollRef} className="flex-1 space-y-1.5 overflow-y-auto p-3">
            {messages.length === 0 && (
              <p className="mt-6 text-center text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                {tr("assist.desc")}
              </p>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-2.5 py-1.5 text-[11px] leading-relaxed ${
                  m.role === "user"
                    ? "bg-sky-600 text-white"
                    : "border border-zinc-200 bg-white text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                }`}>
                  {m.role === "assistant" && m.reasoning && (
                    <div className="mb-1 max-h-24 overflow-y-auto border-l-2 border-zinc-300 pl-2 text-[10px] italic leading-relaxed text-zinc-500 dark:border-zinc-600 dark:text-zinc-400">
                      {m.reasoning}
                    </div>
                  )}
                  {m.content || (busy && i === messages.length - 1 ? tr("assist.thinking") : "")}
                  {busy && i === messages.length - 1 && m.content && <span className="animate-pulse">▌</span>}
                </div>
              </div>
            ))}
          </div>

          {/* 추천 확인 (사용자가 적용/무시 결정) */}
          {rec && (
            <div className="border-t border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40">
              <p className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">{tr("assist.recommend")}</p>
              {rec.picks.length > 0 ? (
                <div className="mt-1 space-y-1">
                  {rec.picks.map(id => (
                    <label key={id} className="flex cursor-pointer items-center gap-2 rounded-md border border-emerald-200 bg-white px-2 py-1.5 dark:border-emerald-900 dark:bg-zinc-900">
                      <input
                        type="checkbox"
                        checked={pickSel.includes(id)}
                        onChange={() => setPickSel(sel => sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id])}
                        className="accent-emerald-600"
                      />
                      <span className="mono truncate text-[11px] text-zinc-800 dark:text-zinc-200">{id}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <div className="mt-1 flex flex-wrap gap-1">
                  {rec.keywords.map(k => (
                    <span key={k} className="mono rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] text-white">{k}</span>
                  ))}
                </div>
              )}
              <div className="mt-2 flex gap-2">
                {rec.picks.length > 0 ? (
                  <button
                    onClick={applyPicks}
                    disabled={pickSel.length === 0 || !onPick}
                    className="flex-1 rounded-md bg-emerald-600 py-1.5 text-[11px] font-medium text-white transition hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {tr("assist.showPicks", { n: pickSel.length })}
                  </button>
                ) : (
                  <button
                    onClick={applyKeywords}
                    className="flex-1 rounded-md bg-emerald-600 py-1.5 text-[11px] font-medium text-white transition hover:bg-emerald-700"
                  >
                    {tr("assist.apply")}
                  </button>
                )}
                {rec.picks.length > 0 && rec.keywords.length > 0 && (
                  <button
                    onClick={applyKeywords}
                    className="rounded-md border border-emerald-400 px-3 py-1.5 text-[11px] text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950"
                  >
                    {tr("assist.showKeywords")}
                  </button>
                )}
                <button
                  onClick={() => setRec(null)}
                  className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-[11px] text-zinc-600 transition hover:bg-zinc-100 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  {tr("assist.dismiss")}
                </button>
              </div>
            </div>
          )}

          {/* 적용 완료 표시 */}
          {!rec && applied && (
            <div className="border-t border-zinc-200 px-3 py-2 dark:border-zinc-700">
              <p className="text-[10px] text-emerald-600 dark:text-emerald-400">{tr("assist.applied")}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {applied.map(k => (
                  <span key={k} className="mono rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] text-white">{k}</span>
                ))}
              </div>
            </div>
          )}

          {/* 입력 */}
          <div className="border-t border-zinc-200 p-3 dark:border-zinc-700">
            {disabled && (
              <p className="mb-2 text-[11px] text-amber-700 dark:text-amber-400">
                <a href="/settings" className="underline">{tr("ai.needSetup")}</a>
              </p>
            )}
            <div className="flex gap-2">
              <input
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => e.key === "Enter" && !e.nativeEvent.isComposing && send()}
                disabled={disabled || busy}
                placeholder={tr("assist.placeholder")}
                className="flex-1 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-sky-500 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-800"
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
        </div>
      )}
    </>
  );
}
