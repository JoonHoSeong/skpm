"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";

import type { AuthError, AuthSession } from "@/lib/auth-api";

type SessionState = { session: AuthSession | null; error?: string };
let pending: Promise<SessionState> | undefined;

async function requestSession(renew: boolean): Promise<SessionState> {
  try {
    const response = await fetch(renew ? "/api/auth/refresh" : "/api/auth/session", {
      method: renew ? "POST" : "GET",
      cache: "no-store",
    });
    if (response.ok) return { session: await response.json() };
    const { error, code }: AuthError = await response.json();
    if (!renew && (response.status === 401 || response.status === 403)) return { session: null };
    return { session: null, error: error || code };
  } catch {
    return { session: null, error: "Network error" };
  }
}

function loadSession(renew = false) {
  if (!pending || renew) {
    const request = requestSession(renew);
    pending = request;
    void request.then(() => {
      if (pending === request) pending = undefined;
    });
  }
  return pending;
}

export function refreshSession() {
  const request = loadSession(true);
  window.dispatchEvent(new Event("skillbrew:session"));
  return request;
}

export function clearSession() {
  pending = undefined;
  window.dispatchEvent(new CustomEvent("skillbrew:session", { detail: { loggedOut: true } }));
}

export function useAuthSession() {
  const [state, setState] = useState<SessionState>();
  useEffect(() => {
    let version = 0;
    function sync(event?: Event) {
      const current = ++version;
      if (event instanceof CustomEvent && event.detail?.loggedOut) {
        setState({ session: null });
        return;
      }
      void loadSession().then(next => {
        if (current === version) setState(next);
      });
    }
    sync();
    window.addEventListener("skillbrew:session", sync);
    return () => {
      version++;
      window.removeEventListener("skillbrew:session", sync);
    };
  }, []);
  return state;
}

/**
 * 헤더 우측 상단 로그인 메뉴
 * - 로그아웃 상태: 🔑 로그인 (→ /settings)
 * - 로그인 상태: 아이디 + 로그아웃 버튼
 */
export function AuthMenu() {
  const { t: tr, locale } = useI18n();
  const state = useAuthSession();
  const { username, isAdmin } = state?.session?.user ?? {};

  async function logout() {
    const response = await fetch("/api/auth/logout", { method: "POST" });
    if (response.ok) clearSession();
    window.location.reload();
  }

  if (!state) {
    return <span className="text-xs text-zinc-400">…</span>;
  }

  if (!username) {
    return (
      <Link
        href="/settings"
        className="rounded-md border border-blue-500 px-2.5 py-1 text-xs font-medium text-blue-600 transition hover:bg-blue-50 dark:border-blue-400 dark:text-blue-400 dark:hover:bg-blue-950"
      >
        {tr("nav.login")}
      </Link>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {isAdmin && (
        <Link
          href="/admin"
          className="rounded-md border border-amber-500/60 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50"
        >
          {{ ko: "🛡️ 관리자", en: "🛡️ Admin", ja: "🛡️ 管理者", zh: "🛡️ 管理后台" }[locale]}
        </Link>
      )}
      <span className="mono text-xs text-zinc-500 dark:text-zinc-400">
        👤 {username}
      </span>
      <button
        onClick={logout}
        className="rounded-md border border-zinc-300 px-2.5 py-1 text-xs text-zinc-600 transition hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800"
      >
        {tr("nav.logout")}
      </button>
    </div>
  );
}
