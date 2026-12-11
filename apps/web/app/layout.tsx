import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { AuthMenu } from "@/components/AuthMenu";
import { ThemeToggle } from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: {
    default: "skpm — AI Agent Skill Registry",
    template: "%s · skpm",
  },
  description:
    "AI 에이전트 스킬 패키지 매니저 skpm의 공개 레지스트리. 검색하고, 확인하고, 한 줄로 설치하세요.",
};

/** 플래시 방지: 하이드레이션 전에 테마 클래스 적용 */
const themeScript = `
(function(){
  try {
    var t = localStorage.getItem("skpm-theme");
    var dark = t ? t === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    if (dark) document.documentElement.classList.add("dark");
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="bg-zinc-50 text-zinc-900 antialiased dark:bg-zinc-950 dark:text-zinc-100">
        <header className="border-b border-zinc-200 dark:border-zinc-800">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
            <Link
              href="/"
              className="mono text-sm font-bold tracking-tight hover:text-blue-600 dark:hover:text-blue-400"
            >
              <span className="text-blue-600 dark:text-blue-400">skpm</span>
              <span className="ml-2 font-normal text-zinc-500 dark:text-zinc-400">
                registry
              </span>
            </Link>
            <div className="flex items-center gap-3">
              <a
                href="https://www.npmjs.com/package/@skpm/cli"
                className="mono text-xs text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                npm
              </a>
              <Link
                href="/settings"
                className="text-xs text-zinc-500 transition hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                ⚙️ 설정
              </Link>
              <AuthMenu />
              <ThemeToggle />
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 pb-20">{children}</main>
        <footer className="border-t border-zinc-200 py-8 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          skpm — 오픈소스 AI 에이전트 스킬 패키지 매니저
        </footer>
      </body>
    </html>
  );
}
