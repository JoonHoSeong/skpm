"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";

/**
 * 헤더 우측 상단 로그인 메뉴
 * - 로그아웃 상태: 🔑 로그인 (→ /settings)
 * - 로그인 상태: 아이디 + 로그아웃 버튼
 */
export function AuthMenu() {
  const { t: tr, locale } = useI18n();
  const [username, setUsername] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active=true;
    const refresh=()=>fetch("/api/auth/me",{cache:"no-store"})
      .then((r) => r.json())
      .then((d: { loggedIn: boolean; username?: string; isAdmin?: boolean }) => {
        if(!active)return;
        setUsername(d.loggedIn ? (d.username ?? "") : null);
        setIsAdmin(d.loggedIn && d.isAdmin === true);
        setChecked(true);
      })
      .catch(() => {if(active)setChecked(true)});
    void refresh();
    window.addEventListener("skillbrew:session",refresh);
    return ()=>{active=false;window.removeEventListener("skillbrew:session",refresh)};
  }, []);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUsername(null);
    setIsAdmin(false);
    window.location.reload(); // 설정 페이지 등 열려 있는 화면 상태 초기화
  }

  if (!checked) {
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
