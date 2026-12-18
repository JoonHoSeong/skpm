"use client";

import Image from "next/image";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { AuthMenu } from "./AuthMenu";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { ThemeToggle } from "./ThemeToggle";

export function SiteHeader() {
  const { t, locale } = useI18n();
  return (
    <header className="border-b border-zinc-200 dark:border-zinc-800">
      <div className="mx-auto flex min-h-14 max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2">
        <Link
          href="/"
          className="mono inline-flex items-center text-sm font-bold tracking-tight hover:text-blue-600 dark:hover:text-blue-400"
        >
          <Image src="/skillbrew.svg" width={30} height={30} alt="" unoptimized className="mr-2" />
          <span className="text-blue-600 dark:text-blue-400">Skillbrew</span>
          <span className="ml-2 hidden sm:inline font-normal text-zinc-500 dark:text-zinc-400">
            registry
          </span>
        </Link>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <Link href="/agents" className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">
            {{ko:"에이전트",en:"Agents",ja:"エージェント",zh:"智能体"}[locale]}
          </Link>
          <Link href="/catalog" className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">
            {{ko:"카탈로그",en:"Catalog",ja:"カタログ",zh:"目录"}[locale]}
          </Link>
          <a
            href="https://www.npmjs.com/package/@skillbrew/cli"
            className="mono hidden text-xs text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 sm:block"
          >
            {t("nav.npm")}
          </a>
          <Link
            href="/settings"
            className="text-xs text-zinc-500 transition hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            {t("nav.settings")}
          </Link>
          <AuthMenu />
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  const { t } = useI18n();
  return (
    <footer className="border-t border-zinc-200 py-8 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
      {t("footer")}
    </footer>
  );
}
