import type { Skill } from "@skillbrew/registry";

export type CliLocale = "en" | "ko" | "ja" | "zh";

const LOCALE_MAP: Record<Exclude<CliLocale, "en">, { label: string; field: "descriptionKo" | "descriptionJa" | "descriptionZh" }> = {
  ko: { label: "KO", field: "descriptionKo" },
  ja: { label: "JA", field: "descriptionJa" },
  zh: { label: "ZH", field: "descriptionZh" },
};

export function detectLocale(explicit?: string): CliLocale {
  const raw = (
    explicit ||
    process.env.SKILLBREW_LANG ||
    process.env.LC_ALL ||
    process.env.LC_MESSAGES ||
    process.env.LANG ||
    Intl.DateTimeFormat().resolvedOptions().locale ||
    "en"
  )
    .trim()
    .toLowerCase();

  if (raw.startsWith("ko")) return "ko";
  if (raw.startsWith("ja")) return "ja";
  if (raw.startsWith("zh")) return "zh";
  return "en";
}

export function localizedDescription(
  skill: Skill,
  locale: CliLocale
): { label: string; text: string } | null {
  if (locale === "en") return null;
  const entry = LOCALE_MAP[locale];
  const text = skill[entry.field];
  if (!text || text === skill.description) return null;
  return { label: entry.label, text };
}
