/** UI locale 코드를 LLM 프롬프트용 언어 이름으로 변환 */
const LANG_NAMES: Record<string, string> = {
  ko: "Korean",
  en: "English",
  ja: "Japanese",
  zh: "Simplified Chinese",
};

export function promptLang(lang: unknown): string {
  return typeof lang === "string" ? LANG_NAMES[lang] ?? "" : "";
}
