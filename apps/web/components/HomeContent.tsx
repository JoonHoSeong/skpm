"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { SkillSearch, type SkillCard } from "./SkillSearch";
import { StatsBar } from "./StatsBar";

interface Stats {
  skillCount: number;
  koreanPercent: number;
  categories: number;
  sources: number;
  targets: number;
  registryUpdatedAt: string;
  updatedTodayCount: number;
}

export function HomeContent({
  cards,
  stats,
}: {
  cards: SkillCard[];
  stats: Stats;
}) {
  const { t, locale } = useI18n();
  const [initCopied, setInitCopied] = useState(false);

  function copyInit() {
    navigator.clipboard
      .writeText("npx @skillbrew/cli init")
      .then(() => {
        setInitCopied(true);
        setTimeout(() => setInitCopied(false), 1500);
      })
      .catch(() => {});
  }

  return (
    <div className="pt-8">
      {/* 상단 통계 바 (클릭하면 설명 펼침) */}
      <StatsBar
        items={[
          { key: "stats.skills", value: stats.skillCount.toLocaleString() },
          { key: "stats.korean", value: stats.koreanPercent + "%" },
          { key: "stats.categories", value: String(stats.categories) },
          { key: "stats.sources", value: String(stats.sources) },
          { key: "stats.targets", value: String(stats.targets) },
          { key: "stats.price", value: t("stats.price.value") },
        ]}
      />

      {/* 히어로 */}
      <section className="pb-10 pt-6 text-center">
        <h1 className="mono text-4xl font-black tracking-tight">
          <span className="text-blue-600 dark:text-blue-400">Skillbrew</span>
        </h1>
        <p className="mt-3 text-lg text-zinc-600 dark:text-zinc-300">
          {t("hero.title")}
        </p>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          {t("hero.subtitle", { count: stats.skillCount.toLocaleString(locale) })}
        </p>
        <p className="mono mt-2 inline-block rounded-full border border-zinc-200 bg-white px-3 py-1 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          {t("hero.synced", {
            date: stats.registryUpdatedAt.slice(0, 10),
            count: stats.updatedTodayCount.toLocaleString(locale),
          })}
        </p>
      </section>

      {/* 메타 스킬 설치 가이드 배너 */}
      <section className="mb-8 rounded-xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-900 dark:bg-blue-950/40">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-sm font-bold text-blue-900 dark:text-blue-200">
              {t("banner.title")}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-blue-800 dark:text-blue-300">
              {t("banner.desc")}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-md bg-zinc-950 px-2.5 py-1.5 dark:bg-black">
              <code className="mono text-xs text-emerald-400">
                <span className="select-none text-zinc-500">$ </span>
                npx @skillbrew/cli init
              </code>
              <button
                onClick={copyInit}
                className={`mono rounded px-2 py-0.5 text-[11px] font-medium transition ${
                  initCopied
                    ? "bg-emerald-600 text-white"
                    : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                }`}
              >
                {initCopied ? "✓" : t("gen.copy")}
              </button>
            </div>
            <a
              href="https://github.com/joonhoseong/skpm/tree/main/packages/meta-skill"
              target="_blank"
              rel="noopener noreferrer"
              className="mono shrink-0 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-blue-700"
            >
              {t("banner.cta")}
            </a>
          </div>
        </div>
      </section>

      {/* 검색 + 카드 그리드 */}
      <SkillSearch skills={cards} />

      {/* 책임 고지 */}
      <p className="mt-12 border-t border-zinc-200 pt-6 text-center text-[11px] leading-relaxed text-zinc-400 dark:border-zinc-800">
        {t("disclaimer")}
      </p>
    </div>
  );
}
