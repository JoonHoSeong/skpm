"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";

interface Me {
  loggedIn: boolean;
  username?: string;
  llm?: { url: string; model: string; apiKeyMasked: string } | null;
}

export default function SettingsPage() {
  const { t: tr } = useI18n();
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
      setLlmMsg(res.ok ? tr("settings.saved") : (data.error ?? ""));
      if (res.ok) setApiKey("");
      const meRes = await fetch("/api/auth/me");
      setMe(await meRes.json());
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl pt-10">
      <h1 className="text-xl font-bold">{tr("settings.title")}</h1>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        {tr("settings.desc")}
      </p>

      {/* 로그인/회원가입 */}
      {!me ? (
        <p className="mt-8 text-sm text-zinc-500">{tr("settings.loading")}</p>
      ) : me.loggedIn ? (
        <div className="mt-6 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-sm">
            {tr("settings.loggedIn", { name: me.username ?? "" })}
            <button
              onClick={logout}
              className="ml-3 rounded border border-zinc-300 px-2 py-0.5 text-xs transition hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800"
            >
              {tr("settings.logout")}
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
              {tr("settings.loginTab")}
            </button>
            <button
              type="button"
              onClick={() => setMode("signup")}
              className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                mode === "signup" ? "bg-blue-600 text-white" : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
              }`}
            >
              {tr("settings.signupBtn")}
            </button>
          </div>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder={tr("settings.username")}
            className="mono mb-2 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={tr("settings.password")}
            className="mono w-full rounded-md border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800"
          />
          {authError && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{authError}</p>}
          <button
            disabled={busy}
            className="mt-3 w-full rounded-md bg-blue-600 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
          >
            {mode === "login" ? tr("settings.loginBtn") : tr("settings.signupBtn")}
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
            {tr("settings.llmTitle")}
          </h2>
          <p className="mt-1 text-[11px] text-violet-700 dark:text-violet-400">
            {tr("settings.llmDesc")}
          </p>
          {me.llm && (
            <p className="mt-2 rounded bg-violet-100 px-2 py-1 text-[11px] text-violet-800 dark:bg-violet-900 dark:text-violet-300">
              {tr("settings.llmSaved")} <span className="mono">{me.llm.url}</span> ·{" "}
              <span className="mono">{me.llm.model}</span> · 키 {me.llm.apiKeyMasked}
            </p>
          )}
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={tr("settings.llmUrl")}
            className="mono mt-3 w-full rounded-md border border-violet-300 bg-white px-3 py-2 text-xs outline-none focus:border-violet-500 dark:border-violet-800 dark:bg-zinc-900"
          />
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={tr("settings.llmModel")}
            className="mono mt-2 w-full rounded-md border border-violet-300 bg-white px-3 py-2 text-xs outline-none focus:border-violet-500 dark:border-violet-800 dark:bg-zinc-900"
          />
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={me.llm ? tr("settings.llmKeyExisting", { masked: me.llm.apiKeyMasked }) : tr("settings.llmKey")}
            className="mono mt-2 w-full rounded-md border border-violet-300 bg-white px-3 py-2 text-xs outline-none focus:border-violet-500 dark:border-violet-800 dark:bg-zinc-900"
          />
          {llmMsg && <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">{llmMsg}</p>}
          <button
            disabled={busy}
            className="mt-3 w-full rounded-md bg-violet-600 py-2 text-sm font-medium text-white transition hover:bg-violet-700 disabled:opacity-50"
          >
            {tr("settings.saveLlm")}
          </button>
        </form>
      )}

      <p className="mt-6 text-[11px] leading-relaxed text-zinc-400">
        {tr("settings.note")}
      </p>
    </div>
  );
}
