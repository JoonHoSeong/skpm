"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { AuthMenu } from "./AuthMenu";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { ThemeToggle } from "./ThemeToggle";

export function SiteHeader() {
  const { t, locale } = useI18n();
  const pathname = usePathname() || "/";

  const navLink = (href: string, label: string) => {
    const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
    return (
      <Link
        href={href}
        className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
          active
            ? "bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/70 dark:text-blue-300"
            : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-100"
        }`}
      >
        {label}
      </Link>
    );
  };

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-200/80 bg-white/85 backdrop-blur dark:border-zinc-800/80 dark:bg-zinc-950/85">
      <div className="mx-auto flex min-h-14 max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <Link
            href="/"
            className="mono mr-2 inline-flex items-center text-sm font-bold tracking-tight hover:text-blue-600 dark:hover:text-blue-400"
          >
            <Image src="/skillbrew.svg" width={28} height={28} alt="" unoptimized className="mr-2" />
            <span className="text-blue-600 dark:text-blue-400">Skillbrew</span>
          </Link>
          <nav aria-label="Primary" className="flex flex-wrap items-center gap-1">
            {navLink("/", { ko: "스킬", en: "Skills", ja: "スキル", zh: "技能" }[locale])}
            {navLink("/agents", { ko: "에이전트", en: "Agents", ja: "エージェント", zh: "智能体" }[locale])}
            {navLink("/catalog", { ko: "카탈로그", en: "Catalog", ja: "カタログ", zh: "目录" }[locale])}
            {navLink("/guide", { ko: "가이드", en: "Guide", ja: "ガイド", zh: "指南" }[locale])}
          </nav>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <a
            href="https://www.npmjs.com/package/@skillbrew/cli"
            target="_blank"
            rel="noreferrer"
            className="mono hidden rounded-md px-2 py-1 text-xs text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 sm:block"
          >
            {t("nav.npm")}
          </a>
          {navLink("/settings", t("nav.settings"))}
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
