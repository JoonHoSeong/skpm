"use client";

import { useEffect, useState } from "react";

import { detectAI, getAISession, type AIStatus } from "@/lib/ai";

/**
 * Chrome 내장 AI(Gemini Nano)로 자연어 질의 → 영어 검색 키워드 변환
 * 모든 처리가 사용자 브라우저 안에서 일어남 (외부 전송 없음)
 */
export function AISearch({ onKeywords }: { onKeywords: (q: string) => void }) {
  const [status, setStatus] = useState<AIStatus>("checking");
  const [nl, setNl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    detectAI().then(setStatus);
  }, []);

  function retry() {
    setStatus("checking");
    detectAI().then(setStatus);
  }

  async function run() {
    if (!nl.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const session = await getAISession();
      if (!session) throw new Error("no session");
      const res = await session.prompt(nl.trim());
      const json = res.slice(res.indexOf("{"), res.lastIndexOf("}") + 1);
      const parsed = JSON.parse(json) as { keywords?: string[] };
      const keywords = (parsed.keywords ?? [])
        .map((k) => String(k).toLowerCase().trim())
        .filter(Boolean);
      if (keywords.length === 0) throw new Error("empty");
      onKeywords(keywords.join(" "));
    } catch {
      setError("AI 응답을 해석하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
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
              ⚠️ 현재 브라우저에서는 AI 검색을 사용할 수 없습니다. 이 기능은{" "}
              <b>Chrome 138+ 데스크톱</b>의 내장 AI(Gemini Nano)를 사용하므로{" "}
              <b>Chrome으로 접속</b>해 주세요.
            </p>
            {retryBtn}
          </>
        );
      case "old-chrome":
        return (
          <>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
              ⚠️ Chrome 버전이 낮습니다 (필요: <b>138+</b>). Chrome을 최신 버전으로
              업데이트해 주세요.
            </p>
            {retryBtn}
          </>
        );
      case "flag-off":
        return (
          <>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
              ⚠️ Chrome 내장 AI가 <b>설정에서 꺼져</b> 있습니다. 아래 순서로 켜 주세요:
            </p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-[11px] leading-relaxed text-amber-700 dark:text-amber-400">
              <li>
                주소창에{" "}
                <code className="mono rounded bg-amber-100 px-1 dark:bg-amber-950">
                  chrome://flags/#prompt-api-for-gemini-nano
                </code>{" "}
                접속 → <b>Enabled</b> 선택
                <CopyFlagBtn text="chrome://flags/#prompt-api-for-gemini-nano" />
              </li>
              <li>
                <code className="mono rounded bg-amber-100 px-1 dark:bg-amber-950">
                  chrome://flags/#optimization-guide-on-device-model
                </code>{" "}
                → <b>Enabled BypassPerfRequirement</b> 선택
              </li>
              <li>하단 <b>Relaunch</b> 로 Chrome 재시작 후 이 페이지로 돌아오기</li>
            </ol>
            {retryBtn}
          </>
        );
      case "downloadable":
        return (
          <>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
              API는 켜져 있지만 <b>AI 모델 다운로드</b>가 필요합니다. 주소창에{" "}
              <code className="mono rounded bg-amber-100 px-1 dark:bg-amber-950">
                chrome://components
              </code>{" "}
              → “Optimization Guide On Device Model” → <b>다운로드</b> 후 새로고침해
              주세요.
            </p>
            {retryBtn}
          </>
        );
      case "downloading":
        return (
          <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">
            ⏳ AI 모델을 다운로드하는 중입니다. 완료되면 자동으로 사용할 수 있습니다.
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
      <div className="flex items-center gap-2">
        <span className="text-sm">✨</span>
        <span className="text-xs font-semibold text-violet-900 dark:text-violet-200">
          AI 검색{" "}
          <span className="font-normal text-violet-600 dark:text-violet-400">
            (Chrome 내장 AI — 로컬 처리, 외부 전송 없음)
          </span>
        </span>
        {status === "available" && (
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400">
            ● 준비됨
          </span>
        )}
      </div>

      {status === "checking" && (
        <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
          Chrome 내장 AI 상태 확인 중…
        </p>
      )}

      {guidance()}

      {(status === "available" || status === "downloadable") && (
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

      {error && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

/** chrome://flags 주소 복사 버튼 (페이지에서 chrome:// 링크 클릭은 불가하므로) */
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
