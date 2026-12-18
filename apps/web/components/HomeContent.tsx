"use client";

import { installCli, registerMetaSkill } from "@/lib/commands";
import Link from "next/link";
import { homeSkills } from "@/lib/skill-view";
import { Feed,type Manifest } from "@skillbrew/registry/contracts";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { SkillSearch, type SkillCard } from "./SkillSearch";
import { StatsBar } from "./StatsBar";

const setupCommands = [installCli, registerMetaSkill].join("\n");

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
  cards: base,
  bundled,
  stats: snapshot,
}: {
  cards: SkillCard[];
  stats: Stats;
  bundled: Manifest[];
}) {
  const { t, locale } = useI18n();
  const [feed,setFeed]=useState<Feed>();
  const [unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/registry",{signal:controller.signal,cache:"no-store"}).then(r=>r.json())
      .then(f=>setFeed(Feed.parse(f))).catch(()=>{if(!controller.signal.aborted)setUnavailable(true)});
    return ()=>controller.abort();
  },[]);
  const cards=useMemo(()=>homeSkills(base,bundled,feed),[base,bundled,feed]);
  const stats={...snapshot,skillCount:cards.length};
  const [initCopied, setInitCopied] = useState(false);

  function copyInit() {
    navigator.clipboard
      .writeText(setupCommands)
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
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          <p className="mono inline-block rounded-full border border-zinc-200 bg-white px-3 py-1 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
            {t("hero.synced", {
              date: stats.registryUpdatedAt.slice(0, 10),
              count: stats.updatedTodayCount.toLocaleString(locale),
            })}
          </p>
          <Link
            href="/catalog"
            className="mono inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-[11px] font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
          >
            {{
              ko: "통합 카탈로그 · 에이전트·규칙·명령·MCP·Hook →",
              en: "Unified Catalog · Agents, Rules, Commands, MCP & Hooks →",
              ja: "統合カタログ · エージェント・ルール・コマンド・MCP →",
              zh: "综合目录 · 智能体、规则、命令、MCP 与 Hook →",
            }[locale]}
          </Link>
        </div>
      </section>

      {/* 메타 스킬 설치 가이드 배너 */}
      <section className="mb-8 rounded-xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-900 dark:bg-blue-950/40">
        <div className="flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <h2 className="text-sm font-bold text-blue-900 dark:text-blue-200">
              {t("banner.title")}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-blue-800 dark:text-blue-300">
              {t("banner.desc")}
            </p>
          </div>
          <div className="flex max-w-full flex-wrap lg:shrink-0 items-center gap-2">
            <div className="flex max-w-full flex-wrap items-center gap-2 rounded-md bg-zinc-950 px-2.5 py-1.5 dark:bg-black">
              <code className="mono whitespace-pre-wrap break-all text-xs leading-5 text-emerald-400">
                {setupCommands}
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
            <Link
              href="/guide"
              className="mono shrink-0 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-blue-700"
            >
              {t("banner.cta")}
            </Link>
          </div>
        </div>
      </section>

      {/* 검색 + 카드 그리드 */}
      {unavailable&&<p role="status" className="text-sm text-amber-700 dark:text-amber-300">{{ko:"게시 목록을 확인할 수 없어 빌드 시점의 목록을 표시합니다.",en:"Showing bundled results. The release feed is unavailable.",ja:"公開一覧を取得できないため同梱版を表示中です。",zh:"无法读取发布列表，当前显示内置结果。"}[locale]}</p>}
      <SkillSearch skills={cards} />

      {/* 책임 고지 */}
      <p className="mt-12 border-t border-zinc-200 pt-6 text-center text-[11px] leading-relaxed text-zinc-400 dark:border-zinc-800">
        {t("disclaimer")}
      </p>
    </div>
  );
}
