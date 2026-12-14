"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";

interface StatItem {
  /** i18n 키 (라벨 = key, 툴팁 = key.tip) */
  key: string;
  value: string;
}

/**
 * 상단 통계 바 — 카드를 클릭하면 아래에 설명이 펼쳐진다
 * (네이티브 title 툴팁은 느리고 모바일에선 안 보이므로 클릭 방식 사용)
 */
export function StatsBar({ items }: { items: StatItem[] }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState<string | null>(null);
  const active = items.find((s) => s.key === expanded);

  return (
    <div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {items.map((s) => {
          const isOpen = expanded === s.key;
          return (
            <button
              key={s.key}
              onClick={() => setExpanded(isOpen ? null : s.key)}
              className={`rounded-lg border px-4 py-3 text-center transition ${
                isOpen
                  ? "border-blue-500 bg-blue-50 dark:border-blue-600 dark:bg-blue-950/40"
                  : "border-zinc-200 bg-white hover:border-blue-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-blue-700"
              }`}
            >
              <p className="mono text-lg font-bold text-blue-600 dark:text-blue-400">
                {s.value}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {t(s.key)}{" "}
                <span
                  className={`mono ${
                    isOpen ? "text-blue-500" : "text-zinc-300 dark:text-zinc-600"
                  }`}
                >
                  {isOpen ? "▴" : "?"}
                </span>
              </p>
            </button>
          );
        })}
      </div>

      {/* 클릭 시 펼쳐지는 설명 */}
      {active && (
        <div className="mt-2 flex items-start justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 dark:border-blue-900 dark:bg-blue-950/40">
          <p className="text-xs leading-relaxed text-blue-900 dark:text-blue-200">
            <b>{t(active.key)}</b> — {t(`${active.key}.tip`)}
          </p>
          <button
            onClick={() => setExpanded(null)}
            className="shrink-0 text-xs text-blue-500 hover:text-blue-700 dark:hover:text-blue-300"
            aria-label={t("modal.close")}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
