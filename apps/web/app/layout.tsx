import type { Metadata } from "next";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n";
import { SiteFooter, SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = {
  icons: { icon: { url: "/skillbrew.svg", type: "image/svg+xml", sizes: "any" } },
  title: {
    default: "Skillbrew — AI Agent Skill Registry",
    template: "%s · Skillbrew",
  },
  description:
    "AI 에이전트 스킬 패키지 매니저 Skillbrew의 공개 레지스트리. 검색하고, 확인하고, 한 줄로 설치하세요.",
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
        <I18nProvider>
          <SiteHeader />
          <main className="mx-auto max-w-6xl px-4 pb-20">{children}</main>
          <SiteFooter />
        </I18nProvider>
      </body>
    </html>
  );
}
