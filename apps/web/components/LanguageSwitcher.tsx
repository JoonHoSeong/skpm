"use client";

import { useEffect, useRef, useState } from "react";
import { LOCALES, LOCALE_LABELS, useI18n, type Locale } from "@/lib/i18n";

/** 헤더의 언어 전환 드롭다운 */
export function LanguageSwitcher() {
  const { locale, setLocale } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="rounded-md border border-zinc-300 px-2 py-1 text-xs text-zinc-600 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        aria-label="언어 선택"
      >
        🌐 {LOCALE_LABELS[locale]}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-1 w-28 overflow-hidden rounded-md border border-zinc-200 bg-white shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
          {LOCALES.map((l) => (
            <button
              key={l}
              onClick={() => {
                setLocale(l as Locale);
                setOpen(false);
              }}
              className={`block w-full px-3 py-1.5 text-left text-xs transition hover:bg-zinc-100 dark:hover:bg-zinc-800 ${
                l === locale
                  ? "font-semibold text-blue-600 dark:text-blue-400"
                  : "text-zinc-600 dark:text-zinc-300"
              }`}
            >
              {LOCALE_LABELS[l as Locale]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
