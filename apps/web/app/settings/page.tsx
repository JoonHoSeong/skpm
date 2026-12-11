"use client";

import { useEffect, useState } from "react";

interface Me {
  loggedIn: boolean;
  username?: string;
  llm?: { url: string; model: string; apiKeyMasked: string } | null;
}

export default function SettingsPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // LLM 설정 폼
  const [url, setUrl] = useState("https://api.openai.com/v1");
  const [model, setModel] = useState("gpt-4o-mini");
  const [apiKey, setApiKey] = useState("");
  const [llmMsg, setLlmMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((data: Me) => {
        setMe(data);
        if (data.llm) {
          setUrl(data.llm.url);
          setModel(data.llm.model);
        }
      });
  }, []);

  async function submitAuth(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setAuthError(null);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error ?? "오류가 발생했습니다.");
        return;
      }
      const meRes = await fetch("/api/auth/me");
      setMe(await meRes.json());
      setUsername("");
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setMe({ loggedIn: false });
  }

  async function saveLlm(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setLlmMsg(null);
    try {
      const res = await fetch("/api/ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, model, apiKey }),
      });
      const data = await res.json();
      setLlmMsg(res.ok ? "✓ 저장 완료 — AI 검색이 등록한 LLM을 사용합니다." : data.error);
      if (res.ok) setApiKey("");
      const meRes = await fetch("/api/auth/me");
      setMe(await meRes.json());
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl pt-10">
      <h1 className="text-xl font-bold">⚙️ 설정</h1>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        AI 검색에 사용할 LLM 엔드포인트와 키를 등록하세요. 키는 서버에 암호화(AES-256-GCM)되어
        저장되며 브라우저로 다시 전송되지 않습니다. 미설정 시 Chrome 내장 AI를 사용합니다.
      </p>

      {/* 로그인/회원가입 */}
      {!me ? (
        <p className="mt-8 text-sm text-zinc-500">확인 중…</p>
      ) : me.loggedIn ? (
        <div className="mt-6 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-sm">
            🔐 <b>{me.username}</b> 님으로 로그인 중
            <button
              onClick={logout}
              className="ml-3 rounded border border-zinc-300 px-2 py-0.5 text-xs transition hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800"
            >
              로그아웃
            </button>
          </p>
        </div>
      ) : (
        <form
          onSubmit={submitAuth}
          className="mt-6 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="mb-3 flex gap-1.5">
            <button
              type="button"
              onClick={() => setMode("login")}
              className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                mode === "login" ? "bg-blue-600 text-white" : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
              }`}
            >
              로그인
            </button>
            <button
              type="button"
              onClick={() => setMode("signup")}
              className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                mode === "signup" ? "bg-blue-600 text-white" : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
              }`}
            >
              회원가입
            </button>
          </div>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="아이디 (3~20자 영문/숫자)"
            className="mono mb-2 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="비밀번호 (8자 이상)"
            className="mono w-full rounded-md border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800"
          />
          {authError && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{authError}</p>}
          <button
            disabled={busy}
            className="mt-3 w-full rounded-md bg-blue-600 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
          >
            {mode === "login" ? "로그인" : "회원가입"}
          </button>
        </form>
      )}

      {/* LLM 설정 (로그인 시에만) */}
      {me?.loggedIn && (
        <form
          onSubmit={saveLlm}
          className="mt-4 rounded-lg border border-violet-300 bg-violet-50 p-4 dark:border-violet-900 dark:bg-violet-950/40"
        >
          <h2 className="text-sm font-bold text-violet-900 dark:text-violet-200">
            ✨ AI 검색용 LLM (OpenAI 호환)
          </h2>
          <p className="mt-1 text-[11px] text-violet-700 dark:text-violet-400">
            OpenAI, OpenRouter, Together, LM Studio 등 OpenAI 호환 API를 등록하면
            Chrome 내장 AI보다 빠른 AI 검색을 사용합니다.
          </p>
          {me.llm && (
            <p className="mt-2 rounded bg-violet-100 px-2 py-1 text-[11px] text-violet-800 dark:bg-violet-900 dark:text-violet-300">
              등록됨: <span className="mono">{me.llm.url}</span> ·{" "}
              <span className="mono">{me.llm.model}</span> · 키 {me.llm.apiKeyMasked}
            </p>
          )}
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="엔드포인트 URL (https://api.openai.com/v1)"
            className="mono mt-3 w-full rounded-md border border-violet-300 bg-white px-3 py-2 text-xs outline-none focus:border-violet-500 dark:border-violet-800 dark:bg-zinc-900"
          />
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="모델명 (gpt-4o-mini 등)"
            className="mono mt-2 w-full rounded-md border border-violet-300 bg-white px-3 py-2 text-xs outline-none focus:border-violet-500 dark:border-violet-800 dark:bg-zinc-900"
          />
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={me.llm ? `API 키 (${me.llm.apiKeyMasked} — 변경 시에만 입력)` : "API 키 (sk-...)"}
            className="mono mt-2 w-full rounded-md border border-violet-300 bg-white px-3 py-2 text-xs outline-none focus:border-violet-500 dark:border-violet-800 dark:bg-zinc-900"
          />
          {llmMsg && <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">{llmMsg}</p>}
          <button
            disabled={busy}
            className="mt-3 w-full rounded-md bg-violet-600 py-2 text-sm font-medium text-white transition hover:bg-violet-700 disabled:opacity-50"
          >
            LLM 설정 저장
          </button>
        </form>
      )}

      <p className="mt-6 text-[11px] leading-relaxed text-zinc-400">
        참고: 등록한 키가 없으면 AI 검색은 Chrome 내장 AI(로컬 처리)로 동작합니다. 일반
        검색(한글 동의어 포함)은 로그인과 무관하게 항상 사용 가능합니다.
      </p>
    </div>
  );
}
