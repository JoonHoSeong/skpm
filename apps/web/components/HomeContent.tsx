"use client";

import { useI18n } from "@/lib/i18n";
import { SkillSearch, type SkillCard } from "./SkillSearch";
import { StatsBar } from "./StatsBar";

interface Stats {
  skillCount: number;
  koreanPercent: number;
  categories: number;
  sources: number;
  targets: number;
}

export function HomeContent({
  cards,
  stats,
}: {
  cards: SkillCard[];
  stats: Stats;
}) {
  const { t, locale } = useI18n();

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
          <a
            href="https://github.com/joonhoseong/skpm/tree/main/packages/meta-skill"
            className="mono shrink-0 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-blue-700"
          >
            {t("banner.cta")}
          </a>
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
