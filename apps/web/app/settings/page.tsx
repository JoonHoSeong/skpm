"use client";

import { useEffect, useMemo, useState } from "react";
import {providers, providerIds, providerFor, modelLabel, liteBase, type Provider} from "@/lib/llm-providers";
import { useI18n } from "@/lib/i18n";

interface Me {
  loggedIn: boolean;
  username?: string;
  llm?: { provider?: Provider; url: string; model: string; apiKeyMasked: string } | null;
}

interface TelemetryState {
  enabled: boolean;
  eventCount: number;
  scope: string[];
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
  const [provider,setProvider]=useState<Provider>("openai");
  const [url, setUrl] = useState("https://api.openai.com/v1");
  const [model, setModel] = useState("gpt-4o-mini");
  const [apiKey, setApiKey] = useState("");
  const [llmMsg, setLlmMsg] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryState | null>(null);
  const [telemetryMsg, setTelemetryMsg] = useState<string | null>(null);

  // 프로바이더 모델 목록 + 등록된 모델이 목록에 없으면(목록 갱신 등) 맨 앞에 추가
  const modelOptions = useMemo(() => {
    const list: string[] = [...providers[provider].models];
    const saved = me?.llm && (me.llm.provider ?? providerFor(me.llm.url)) === provider ? me.llm.model : null;
    if (saved && !list.includes(saved)) list.unshift(saved);
    return list;
  }, [provider, me]);

  async function refreshTelemetry() {
    const r = await fetch("/api/followup");
    if (r.ok) {
      const d = await r.json();
      setTelemetry(d.telemetry);
    } else {
      setTelemetry(null);
    }
  }

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((data: Me) => {
        setMe(data);
        if (data.llm) {
          setProvider((data.llm.provider??providerFor(data.llm.url)));
          setUrl(data.llm.url);
          setModel(data.llm.model);
        }
        if (data.loggedIn) void refreshTelemetry();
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
      const nextMe: Me = await meRes.json();
      setMe(nextMe);
      setProvider(nextMe.llm ? (nextMe.llm.provider??providerFor(nextMe.llm.url)) : "openai");
      setUrl(nextMe.llm?.url ?? "https://api.openai.com/v1");
      setModel(nextMe.llm?.model ?? "gpt-4o-mini");
      setApiKey("");
      setLlmMsg(null);
      if (nextMe.loggedIn) void refreshTelemetry();
      window.dispatchEvent(new Event("skillbrew:session"));
      setUsername("");
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setApiKey("");
    setLlmMsg(null);
    setMe({ loggedIn: false });
    setTelemetry(null);
    window.dispatchEvent(new Event("skillbrew:session"));
  }

  async function updateTelemetry(action: "setTelemetry" | "deleteTelemetry", enabled?: boolean) {
    setBusy(true);
    setTelemetryMsg(null);
    try {
      const res = await fetch("/api/followup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "setTelemetry" ? { action, enabled } : { action }),
      });
      if (res.ok) {
        await refreshTelemetry();
        setTelemetryMsg(
          action === "deleteTelemetry"
            ? "모든 사용 통계 데이터를 삭제하고 수집을 비활성화했습니다."
            : enabled
              ? "선택적 사용 통계 수집을 활성화했습니다."
              : "선택적 사용 통계 수집을 비활성화했습니다."
        );
      }
    } finally {
      setBusy(false);
    }
  }

  function selectProvider(id: Provider) {
    const stored = me?.llm && (me.llm.provider??providerFor(me.llm.url))===id ? me.llm : null;
    setProvider(id);
    setUrl(stored?.url ?? (id==="litellm" ? process.env.NEXT_PUBLIC_LITELLM_URL??"" : providers[id].url));
    setModel(stored?.model ?? providers[id].models[0] ?? "");
    setApiKey("");
    setLlmMsg(null);
  }

  async function verifyLlm(testOnly: boolean) {
    setBusy(true);
    setLlmMsg(tr("check.checking"));
    try {
      const res = await fetch("/api/ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, url, model, apiKey, testOnly }),
      });
      const data = await res.json();
      setLlmMsg(tr("check." + (data.code ?? "network")));
      if (!res.ok || testOnly) return;
      setMe(prev => prev && {...prev,llm:data.llm});
      setUrl(data.llm.url);
      setModel(data.llm.model);
      setApiKey("");
      window.dispatchEvent(new Event("skillbrew:session"));
    } catch {
      setLlmMsg(tr("check.network"));
    } finally {
      setBusy(false);
    }
  }

  async function deleteLlm() {
    setBusy(true);
    setLlmMsg(null);
    try {
      const res = await fetch("/api/ai/config", { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setLlmMsg(data.error ?? "삭제에 실패했습니다.");
        return;
      }
      setProvider("openai");
      setUrl("https://api.openai.com/v1");
      setModel("gpt-4o-mini");
      setApiKey("");
      setLlmMsg(tr("settings.deletedLlm"));
      const meRes = await fetch("/api/auth/me");
      setMe(await meRes.json());
      window.dispatchEvent(new Event("skillbrew:session"));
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
              disabled={busy}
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
          onSubmit={e=>{e.preventDefault();void verifyLlm(false)}}
          onChange={()=>setLlmMsg(null)}
          className="mt-4 rounded-lg border border-violet-300 bg-violet-50 p-4 dark:border-violet-900 dark:bg-violet-950/40"
        >
          <h2 className="text-sm font-bold text-violet-900 dark:text-violet-200">
            {tr("settings.llmTitle")}
          </h2>
          <p className="mt-1 text-[11px] text-violet-700 dark:text-violet-400">
            {tr("check.hint")}
          </p>
          {me.llm && (
            <p className="mt-2 rounded bg-violet-100 px-2 py-1 text-[11px] text-violet-800 dark:bg-violet-900 dark:text-violet-300">
              {tr("settings.llmSaved")} <span className="mono">{me.llm.url}</span> ·{" "}
              <span className="mono">{me.llm.model}</span> · {me.llm.apiKeyMasked}
            </p>
          )}
          <label htmlFor="llm-provider" className="mt-3 block text-xs font-medium">{tr("llm.provider")}</label>
          <select id="llm-provider" disabled={busy} value={provider}
            onChange={e=>selectProvider(e.target.value as Provider)}
            className="mt-1 w-full rounded-md border border-violet-300 bg-white px-3 py-2 text-sm dark:border-violet-800 dark:bg-zinc-900">
            {providerIds.map(id=><option key={id} value={id}>{id==="custom"?tr("llm.custom"):providers[id].name}</option>)}
          </select>
          {provider==="codex" && <p className="mt-2 text-xs">{tr("llm.codex")}</p>}
          {provider==="litellm" && <p className="mt-2 text-xs">{tr("llm.proxy")}</p>}
          {provider==="custom" || provider==="litellm" ? <input
            onBlur={()=>{if(provider==="litellm")setUrl(liteBase(url))}}
            aria-label={tr("settings.llmUrl")}
            disabled={busy}
            value={url}
            onChange={(e) => {setUrl(e.target.value);setApiKey("")}}
            placeholder={provider==="litellm"?"https://litellm.example.com/v1":tr("settings.llmUrl")}
            className="mono mt-3 w-full rounded-md border border-violet-300 bg-white px-3 py-2 text-xs outline-none focus:border-violet-500 dark:border-violet-800 dark:bg-zinc-900"
          /> : <p className="mono mt-1 break-all text-[11px] text-zinc-600 dark:text-zinc-400">{url}</p>}
          <label htmlFor="llm-model" className="mt-3 block text-xs font-medium">{tr("llm.model")}</label>
          {modelOptions.length > 0 && (
            <div className="mt-1 grid gap-1.5 sm:grid-cols-2">
              {modelOptions.map(id => (
                <button type="button" key={id} disabled={busy}
                  onClick={()=>{setModel(id);setLlmMsg(null)}} aria-pressed={model===id}
                  className={`rounded-md border px-2.5 py-2 text-left transition ${model===id
                    ? "border-violet-600 bg-violet-700 text-white"
                    : "border-violet-300 hover:border-violet-500 dark:border-violet-800"}`}>
                  <span className="block truncate text-xs font-medium">{modelLabel(id)}</span>
                  <span className={`mono block truncate text-[10px] ${model===id ? "text-violet-100" : "text-zinc-500 dark:text-zinc-400"}`}>{id}</span>
                </button>
              ))}
            </div>
          )}
          <input
            id="llm-model"
            disabled={busy}
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={tr("settings.llmModel")}
            className="mono mt-2 w-full rounded-md border border-violet-300 bg-white px-3 py-2 text-xs outline-none focus:border-violet-500 dark:border-violet-800 dark:bg-zinc-900"
          />
          <input
            type="password"
            disabled={busy}
            aria-label={tr("settings.llmKey")}
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={me.llm && url===me.llm.url ? tr("settings.llmKeyExisting", { masked: me.llm.apiKeyMasked }) : tr("settings.llmKey")}
            className="mono mt-2 w-full rounded-md border border-violet-300 bg-white px-3 py-2 text-xs outline-none focus:border-violet-500 dark:border-violet-800 dark:bg-zinc-900"
          />
          {llmMsg && <p role="status" className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">{llmMsg}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={()=>void verifyLlm(true)}
              className="rounded-md border border-violet-400 px-3 py-2 text-sm font-medium text-violet-800 disabled:opacity-50 dark:text-violet-200">
              {tr("check.test")}
            </button>
            <button
              disabled={busy}
              className="flex-1 rounded-md bg-violet-600 py-2 text-sm font-medium text-white transition hover:bg-violet-700 disabled:opacity-50"
            >
              {tr("check.save")}
            </button>
            {me.llm && (
              <button
                type="button"
                disabled={busy}
                onClick={deleteLlm}
                className="rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:bg-zinc-900 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                {tr("settings.deleteLlm")}
              </button>
            )}
          </div>
        </form>
      )}

      {me?.loggedIn && telemetry && (
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold">📊 선택적 사용 통계 (기본 비활성화)</h2>
            <span className="mono text-xs text-zinc-500">
              {telemetry.enabled ? "활성화됨" : "비활성화됨"} · 기록 {telemetry.eventCount}건
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
            명시적으로 동의한 경우에만 수집됩니다. 소스 코드, 비밀값, 로컬 파일 경로는 절대 수집하지 않습니다.
          </p>
          <ul className="mt-2 list-disc pl-5 text-[11px] text-zinc-500 dark:text-zinc-400">
            {telemetry.scope.map((item) => (
              <li key={item} className="mono">{item}</li>
            ))}
          </ul>
          {telemetryMsg && <p className="mt-2 text-xs text-blue-600 dark:text-blue-400">{telemetryMsg}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void updateTelemetry("setTelemetry", !telemetry.enabled)}
              className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
            >
              {telemetry.enabled ? "수집 끄기" : "수집 켜기 (Opt-in)"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void updateTelemetry("deleteTelemetry")}
              className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40"
            >
              수집된 통계 모두 삭제
            </button>
          </div>
        </section>
      )}

      <p className="mt-6 text-[11px] leading-relaxed text-zinc-400">
        {tr("settings.note")}
      </p>
    </div>
  );
}
