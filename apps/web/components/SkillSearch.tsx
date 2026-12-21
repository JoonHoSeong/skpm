"use client";

import { useEffect, useMemo, useState } from "react";
import { AISearch } from "@/components/AISearch";
import { HelpAssistant } from "@/components/HelpAssistant";
import { useI18n, type Locale } from "@/lib/i18n";
import { customCommandDirectory } from "@/lib/skill-view";

export interface SkillCard {
  id: string;
  mappedKey?: string;
  name: string;
  description: string;
  /** 사전 번역된 한국어 요약 (없으면 description 표시) */
  descriptionKo?: string;
  descriptionJa?: string;
  descriptionZh?: string;
  /** 상세 설명 (커뮤니티 스킬은 대부분 없음) */
  longDescription?: string;
  tags: string[];
  version: string;
  author: string;
  targets: string[];
  repoUrl: string;
  stars?: number;
  updatedAt?: string;
  isUpdatedToday?: boolean;
  isOfficial?: boolean;
  isFeatured?: boolean;
}

const PAGE = 48;

function repoLabel(repoUrl?: string): string {
  if (!repoUrl) return "";
  try {
    const u = new URL(repoUrl);
    if (u.hostname === "github.com") {
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts.length >= 2) return parts[0] + "/" + parts[1];
    }
    return u.hostname;
  } catch {
    return "";
  }
}

/** 현재 언어의 사전 번역 설명을 고른다 — 없으면 영어 원문으로 폴백 */
export function localizedDescription(
  s: SkillCard,
  locale: Locale
): string {
  if (locale === "ko" && s.descriptionKo) return s.descriptionKo;
  if (locale === "ja" && s.descriptionJa) return s.descriptionJa;
  if (locale === "zh" && s.descriptionZh) return s.descriptionZh;
  return s.description;
}



/** 지원 타깃 목록 (레지스트리 SUPPORTED_TARGETS 와 동기) */
const ALL_TARGETS = [
  "claude",
  "cursor",
  "windsurf",
  "codex",
  "antigravity",
  "gemini",
  "copilot",
  "opencode",
  "cline",
  "roo",
  "kiro",
  "pi",
  "hermes",
  "harness",
  "qwen",
  "openclaw",
  "custom",
] as const;

/** SKILL.md 기반 포터블/커스텀 타깃 (공식 targets 미포함 시에도 --force 불필요) */
const PORTABLE_OR_CUSTOM = new Set([
  "custom",
  "antigravity",
  "gemini",
  "copilot",
  "opencode",
  "cline",
  "roo",
  "kiro",
  "pi",
  "hermes",
  "qwen",
  "openclaw",
]);

/**
 * 한국어 → 영어 검색 키워드 매핑
 * (수집된 스킬 설명은 대부분 영어이므로 한글 질의를 영어 후보로 확장)
 */
const KO_EN: Record<string, string[]> = {
  보안: ["security", "injection", "vulnerability", "owasp", "auth", "secret", "cve"],
  해킹: ["security", "pentest", "exploit"],
  리뷰: ["review", "code-review"],
  디버깅: ["debug", "debugging", "bug", "error"],
  버그: ["bug", "debugging", "fix"],
  테스트: ["test", "testing", "tdd", "e2e", "pytest", "jest"],
  성능: ["performance", "optimization", "perf", "profiling"],
  최적화: ["optimization", "performance", "refactor"],
  디자인: ["design", "ui", "ux", "css", "figma"],
  프론트엔드: ["frontend", "react", "vue", "css", "tailwind"],
  백엔드: ["backend", "api", "server"],
  웹: ["web", "frontend", "backend", "html"],
  문서: ["docs", "documentation", "docx", "readme"],
  커밋: ["commit", "git", "conventional"],
  깃: ["git", "github"],
  배포: ["deploy", "deployment", "ci", "cd", "docker"],
  데이터베이스: ["database", "sql", "db"],
  데이터: ["data", "analysis", "sql", "pandas"],
  과학: ["science", "scientific", "research", "bio"],
  연구: ["research", "science", "paper"],
  메모리: ["memory", "context", "persistence"],
  에이전트: ["agent", "agents", "orchestration"],
  슬라이드: ["slide", "pptx", "presentation", "deck"],
  발표: ["presentation", "slide", "pptx"],
  엑셀: ["xlsx", "excel", "spreadsheet"],
  문서작성: ["docx", "word", "writing"],
  워드: ["docx", "word"],
  글쓰기: ["writing", "prose", "content", "copywriting"],
  마케팅: ["marketing", "cro", "copywriting", "seo"],
  번역: ["translate", "translation", "i18n"],
  이메일: ["email", "outreach"],
  회의: ["meeting", "notes", "minutes"],
  이미지: ["image", "photo", "svg"],
  스크린샷: ["screenshot", "image"],
  영상: ["video", "gif"],
  음악: ["audio", "music", "sound"],
  금융: ["finance", "financial", "fintech"],
  법률: ["legal", "law"],
  교육: ["education", "learning", "teaching", "tutor"],
  게임: ["game", "gaming"],
  지도: ["map", "geospatial", "gis"],
  위치: ["geospatial", "map", "location"],
  아키텍처: ["architecture", "diagram", "system"],
  다이어그램: ["diagram", "chart", "visualization"],
  차트: ["chart", "visualization", "graph"],
  클라우드: ["cloud", "aws", "azure", "kubernetes"],
  인프라: ["infrastructure", "devops", "terraform", "kubernetes"],
  파이썬: ["python", "py"],
  러스트: ["rust"],
  자바: ["java", "jvm", "spring"],
  타입스크립트: ["typescript", "ts"],
  리액트: ["react", "next", "jsx"],
  안드로이드: ["android", "mobile"],
  ios: ["ios", "swift", "mobile"],
  ai: ["ai", "llm", "agent", "model"],
  llm: ["llm", "prompt", "ai", "model"],
  자동화: ["automation", "workflow", "bot"],
  스크래핑: ["scraping", "crawl", "web"],
  요약: ["summarize", "summary"],
};

/** 검색어 토큰을 매칭 후보 단어들로 확장 */
/** 짧은 토큰(3자 이하)은 단어 경계 매칭, 긴 토큰은 부분 문자열 매칭 */
function matchesTerm(haystack: string, term: string): boolean {
  if (term.length <= 3) {
    try {
      return new RegExp(`(^|[^a-z0-9가-힣])${term}([^a-z0-9가-힣]|$)`, "i").test(haystack);
    } catch {
      return haystack.includes(term);
    }
  }
  return haystack.includes(term);
}

function expandToken(token: string): string[] {
  const t = token.toLowerCase();
  const extra = [...(KO_EN[t] ?? [])]; // 원본 배열 복사 (자기 참조 push로 맵 오염 방지)
  // 부분 일치 키도 지원 (예: "보안검색" → 보안 포함)
  for (const ko of Object.keys(KO_EN)) {
    if (t.length > 1 && ko.length > 1 && (t.includes(ko) || ko.includes(t))) {
      extra.push(...KO_EN[ko]);
      break;
    }
  }
  return [t, ...extra];
}

function CopyButton({ command }: { command: string }) {
  const { t: tr } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        navigator.clipboard
          .writeText(command)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
          .catch(() => {});
      }}
      className={`mono shrink-0 rounded-md px-2 py-1 text-[10px] transition ${
        copied
          ? "bg-emerald-600 text-white"
          : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700"
      }`}
      title={command}
    >
      {copied ? tr("search.card.copied") : tr("search.card.copy")}
    </button>
  );
}

function Checkbox({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: () => void;
}) {
  const { t: tr } = useI18n();
  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onChange();
      }}
      aria-label={checked ? tr("card.deselect") : tr("card.select")}
      className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border text-[10px] transition ${
        checked
          ? "border-blue-600 bg-blue-600 text-white"
          : "border-zinc-300 bg-white text-transparent hover:border-blue-400 dark:border-zinc-600 dark:bg-zinc-800"
      }`}
    >
      ✓
    </button>
  );
}

/** 카드 클릭 시 열리는 상세 모달 (툴팁형) */
function SkillDetailModal({
  skill,
  onClose,
}: {
  skill: SkillCard;
  onClose: () => void;
}) {
  const { t: tr, locale } = useI18n();
  const [copied, setCopied] = useState(false);
  const desc = localizedDescription(skill, locale);
  const isTranslated = desc !== skill.description;
  const command = `npx @skillbrew/cli add ${skill.id}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-base font-bold">{skill.name}</h3>
              {skill.isOfficial && (
                <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                  {tr("badge.official")}
                </span>
              )}
              {!skill.isOfficial && skill.isFeatured && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                  {tr("badge.featured")}
                </span>
              )}
              {skill.isUpdatedToday && (
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  {tr("badge.updatedToday")}
                </span>
              )}
            </div>
            <p className="mono mt-0.5 text-[11px] text-zinc-400 dark:text-zinc-500">
              {skill.id} · v{skill.version} · {skill.author}
              {skill.updatedAt ? ` · ${skill.updatedAt.slice(0, 10)}` : ""}
            </p>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 text-zinc-400 transition hover:text-zinc-700 dark:hover:text-zinc-200"
            aria-label={tr("modal.close")}
          >
            ✕
          </button>
        </div>

        {/* 설명 */}
        <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
          {desc}
        </p>
        {isTranslated && (
          <div className="mt-2 rounded-md bg-zinc-50 px-3 py-2 text-xs leading-relaxed text-zinc-500 dark:bg-zinc-800/70 dark:text-zinc-400">
            <span className="mono mr-1.5 font-semibold text-zinc-400">EN</span>
            {skill.description}
          </div>
        )}
        {skill.longDescription && (
          <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            {skill.longDescription}
          </p>
        )}
        {isTranslated && (
          <p className="mt-2 text-[10px] text-zinc-400">
            {tr("modal.translated")}
          </p>
        )}

        {/* 태그/타깃 */}
        <div className="mt-3 flex flex-wrap gap-1">
          {skill.targets.map((t) => (
            <span
              key={t}
              className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-700 dark:bg-blue-950 dark:text-blue-300"
            >
              {t}
            </span>
          ))}
          {skill.tags.map((t) => (
            <span
              key={t}
              className="mono rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
            >
              #{t}
            </span>
          ))}
        </div>

        {/* 설치 명령어 */}
        <div className="mt-4 flex items-center gap-2 rounded-md bg-zinc-950 px-3 py-2 dark:bg-black">
          <code className="mono flex-1 overflow-x-auto whitespace-nowrap text-xs text-emerald-400">
            <span className="select-none text-zinc-500">$ </span>
            {command}
          </code>
          <button
            onClick={() =>
              navigator.clipboard
                .writeText(command)
                .then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                })
                .catch(() => {})
            }
            className={`mono shrink-0 rounded-md px-2 py-1 text-xs font-medium transition ${
              copied
                ? "bg-emerald-600 text-white"
                : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
            }`}
          >
            {copied ? "✓" : tr("gen.copy")}
          </button>
        </div>
        <p className="mt-1.5 text-[10px] text-zinc-400">
          {tr("modal.installHint")}
        </p>

        {/* GitHub 링크 */}
        <a
          href={skill.repoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mono mt-4 block rounded-md border border-zinc-300 py-2 text-center text-xs text-zinc-600 transition hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {tr("modal.github")}
        </a>
        <p className="mt-2 text-center text-[10px] text-zinc-400">
          {tr("modal.responsibility")}
        </p>
      </div>
    </div>
  );
}

/** 설치 명령어 생성 패널 — 타깃 여러 개 선택 시 타깃별 명령어를 모두 표시 */
function GeneratePanel({
  selected,
  onClose,
}: {
  selected: SkillCard[];
  onClose: () => void;
}) {
  const { t: tr } = useI18n();
  const [targets, setTargets] = useState<Set<string>>(new Set(["claude"]));
  const [isGlobal, setIsGlobal] = useState(false);
  const [dir, setDir] = useState(".skpm/skills");
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const ids = selected.map((s) => s.id).join(" ");

  function toggleTarget(t: string) {
    setTargets((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  }

  const orderedTargets = ALL_TARGETS.filter((t) => targets.has(t));
  const validCustomDir = !targets.has("custom") || customCommandDirectory(dir, isGlobal);
  const copyableTargets = orderedTargets.filter((t) => t !== "custom" || validCustomDir);

  function commandFor(t: string): string {
    return (
      `npx @skillbrew/cli add ${ids}` +
      ` --target ${t}` +
      (isGlobal || t === "hermes" ? " --global" : "") +
      (t === "custom" ? ` --dir ${dir}` : "")
    );
  }

  const combinedCommand = (() => {
    if (orderedTargets.length <= 1) return null;
    if (orderedTargets.includes("custom")) return null;
    if (orderedTargets.includes("hermes") && !isGlobal) return null;
    return (
      `npx @skillbrew/cli add ${ids}` +
      ` --target ${orderedTargets.join(",")}` +
      (isGlobal ? " --global" : "")
    );
  })();

  async function copy(text: string, idx: number) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1500);
    } catch {}
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold">
            {tr("gen.title")}{" "}
            <span className="font-normal text-zinc-400">
              ({tr("gen.selected", { count: selected.length })})
            </span>
          </h3>
          <button
            onClick={onClose}
            className="text-zinc-400 transition hover:text-zinc-700 dark:hover:text-zinc-200"
          >
            ✕
          </button>
        </div>

        {/* 선택된 스킬 목록 */}
        <div className="mono mt-3 max-h-24 overflow-y-auto rounded-md bg-zinc-50 p-2.5 text-[11px] leading-relaxed text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
          {selected.map((s) => (
            <div key={s.id}>
              {s.id}{" "}
              <span className="text-zinc-400">({s.targets.join(", ")})</span>
            </div>
          ))}
        </div>

        {/* 타깃 다중 선택 */}
        <div className="mt-4">
          <p className="mb-1.5 text-xs font-semibold">
            {tr("gen.target")}{" "}
            <span className="font-normal text-zinc-400">
              {tr("gen.targetHint")}
            </span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {ALL_TARGETS.map((t) => (
              <button
                key={t}
                onClick={() => toggleTarget(t)}
                className={`mono rounded-md px-2.5 py-1 text-xs transition ${
                  targets.has(t)
                    ? "bg-blue-600 text-white"
                    : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
                }`}
              >
                {targets.has(t) ? "✓ " : ""}
                {t === "hermes" ? "hermes (--global)" : t}
              </button>
            ))}
          </div>
        </div>

        {/* 설치 범위 */}
        <div className="mt-4">
          <p className="mb-1.5 text-xs font-semibold">{tr("gen.scope")}</p>
          <div className="flex gap-1.5">
            <button
              onClick={() => setIsGlobal(false)}
              className={`flex-1 rounded-md px-3 py-2 text-xs transition ${
                !isGlobal
                  ? "bg-blue-600 text-white"
                  : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"
              }`}
            >
              {tr("gen.project")}
            </button>
            <button
              onClick={() => setIsGlobal(true)}
              className={`flex-1 rounded-md px-3 py-2 text-xs transition ${
                isGlobal
                  ? "bg-blue-600 text-white"
                  : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"
              }`}
            >
              {tr("gen.global")}
            </button>
          </div>
          <p className="mt-1 text-[10px] text-zinc-400">
            {isGlobal ? tr("gen.scopeGlobal") : tr("gen.scopeProject")}
          </p>
        </div>

        {/* custom dir (custom 선택 시) */}
        {targets.has("custom") && (
          <div className="mt-4">
            <p className="mb-1.5 text-xs font-semibold">
              {tr("gen.customDir")}{" "}
              {isGlobal && (
                <span className="font-normal text-amber-600">
                  {tr("gen.customDirGlobal")}
                </span>
              )}
            </p>
            <input
              value={dir}
              onChange={(e) => setDir(e.target.value)}
              className="mono w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-900"
            />
          </div>
        )}

        {/* 생성된 명령어들 */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-xs font-semibold">
              {tr("gen.generated")}{" "}
              <span className="font-normal text-zinc-400">
                ({tr("gen.targetCount", { count: orderedTargets.length })})
              </span>
            </p>
            {copyableTargets.length > 1 && (
              <button
                onClick={() => copy(copyableTargets.map(commandFor).join("\n"), -1)}
                className="mono rounded border border-zinc-300 px-2 py-0.5 text-[10px] text-zinc-500 transition hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800"
              >
                {copiedIdx === -1 ? tr("search.card.copied") : tr("gen.copyAll")}
              </button>
            )}
          </div>

          {orderedTargets.length === 0 ? (
            <p className="rounded-md bg-zinc-50 p-3 text-xs text-zinc-500 dark:bg-zinc-800">
              {tr("gen.noTarget")}
            </p>
          ) : (
            <div className="space-y-2">
              {combinedCommand && (
                <div className="flex items-center gap-2 rounded-md border border-blue-800/60 bg-zinc-950 px-3 py-2 dark:bg-black">
                  <span className="mono min-w-20 shrink-0 text-[10px] font-semibold text-blue-400">
                    [all]
                  </span>
                  <code className="mono flex-1 overflow-x-auto whitespace-nowrap text-xs text-emerald-400">
                    {combinedCommand}
                  </code>
                  <button
                    onClick={() => copy(combinedCommand, -2)}
                    className={`mono shrink-0 rounded-md px-2 py-1 text-xs font-medium transition ${
                      copiedIdx === -2
                        ? "bg-emerald-600 text-white"
                        : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                    }`}
                  >
                    {copiedIdx === -2 ? "✓" : tr("gen.copy")}
                  </button>
                </div>
              )}
              {orderedTargets.map((t, idx) => {
                const hasCompatWarning =
                  !PORTABLE_OR_CUSTOM.has(t) && selected.some((s) => !s.targets.includes(t));
                const invalidCustom = t === "custom" && !validCustomDir;
                return (
                  <div key={t}>
                    {invalidCustom ? (
                      <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                        {tr("gen.customDirInvalid")}
                      </p>
                    ) : (
                      <div className="flex items-center gap-2 rounded-md bg-zinc-950 px-3 py-2 dark:bg-black">
                        <span className="mono min-w-20 shrink-0 text-[10px] text-zinc-500">
                          [{t}]
                        </span>
                        <code className="mono flex-1 overflow-x-auto whitespace-nowrap text-xs text-emerald-400">
                          {commandFor(t)}
                        </code>
                        <button
                          onClick={() => copy(commandFor(t), idx)}
                          className={`mono shrink-0 rounded-md px-2 py-1 text-xs font-medium transition ${
                            copiedIdx === idx
                              ? "bg-emerald-600 text-white"
                              : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                          }`}
                        >
                          {copiedIdx === idx ? "✓" : tr("gen.copy")}
                        </button>
                      </div>
                    )}
                    {hasCompatWarning && (
                      <p className="mt-0.5 pl-1 text-[10px] text-amber-600 dark:text-amber-400">
                        {tr("gen.forceWarn", {
                          count: selected.filter((s) => !s.targets.includes(t)).length,
                        })}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {orderedTargets.length > 0 && (
            <p className="mt-2 text-[10px] leading-relaxed text-zinc-400">
              {tr("gen.pasteHint", {
                scope: isGlobal ? tr("gen.global") : tr("gen.project"),
              })}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function SkillSearch({ skills }: { skills: SkillCard[] }) {
  const { t: tr, locale } = useI18n();
  const [q, setQ] = useState("");
  const [repoQuery, setRepoQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<"all" | "updated" | "official" | "featured">("all");
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<Map<string, SkillCard>>(new Map());
  const [showGenerator, setShowGenerator] = useState(false);
  // AI 검색이 추출한 키워드 (검색창 입력과 별개로 OR 매칭)
  const [aiKeywords, setAiKeywords] = useState<string[]>([]);
  // 카드 클릭 시 열리는 상세 모달
  const [detail, setDetail] = useState<SkillCard | null>(null);

  useEffect(() => {
    const qp = new URLSearchParams(window.location.search);
    const sp = qp.get("repo") ?? qp.get("source");
    if (sp) setRepoQuery(sp);
  }, []);

  const repoOptions = useMemo(
    () => Array.from(new Set(skills.map((s) => repoLabel(s.repoUrl) || s.author).filter(Boolean))).sort(),
    [skills]
  );

  const updatedTodayCount = useMemo(
    () => skills.filter((s) => s.isUpdatedToday).length,
    [skills]
  );
  const officialCount = useMemo(
    () => skills.filter((s) => s.isOfficial).length,
    [skills]
  );
  const featuredCount = useMemo(
    () => skills.filter((s) => s.isFeatured).length,
    [skills]
  );

  const filtered = useMemo(() => {
    const tokens = q.trim().split(/\s+/).filter(Boolean);
    const repoTerm = repoQuery.trim().toLowerCase();
    const hasQuery = tokens.length > 0 || aiKeywords.length > 0;
    return skills.filter((s) => {
      if (quickFilter === "updated" && !s.isUpdatedToday) return false;
      if (quickFilter === "official" && !s.isOfficial) return false;
      if (quickFilter === "featured" && !s.isFeatured) return false;
      if (repoTerm) {
        const providerHay = [repoLabel(s.repoUrl), s.repoUrl, s.author, ...s.tags].join(" ").toLowerCase();
        if (!providerHay.includes(repoTerm)) return false;
      }
      if (!hasQuery) return true;
      const haystack = (
        s.id +
        " " +
        s.name.toLowerCase() +
        " " +
        s.description.toLowerCase() +
        " " +
        (s.descriptionKo ?? "") +
        " " +
        s.tags.join(" ").toLowerCase()
      );
      // 검색창 토큰 (한글 → 영어 동의어 확장) 중 하나라도 매칭
      if (tokens.some((token) => expandToken(token).some((c) => matchesTerm(haystack, c)))) {
        return true;
      }
      // AI 추출 키워드 중 하나라도 매칭
      if (aiKeywords.some((k) => matchesTerm(haystack, k))) return true;
      return false;
    });
  }, [skills, q, repoQuery, quickFilter, aiKeywords]);

  const visible = filtered.slice(0, limit);

  function toggleSelect(s: SkillCard) {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(s.id)) next.delete(s.id);
      else next.set(s.id, s);
      return next;
    });
  }

  return (
    <section id="skills">
      {/* AI 검색 (Chrome 내장 AI) */}
      <AISearch
        onKeywords={(kws) => {
          setAiKeywords(kws);
          setLimit(PAGE);
        }}
      />

      {/* 검색창 */}
      <div className="sticky top-14 z-10 -mx-4 border-b border-zinc-200 bg-zinc-50/95 px-4 py-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
        <div className="flex flex-wrap gap-2">
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setLimit(PAGE);
            }}
            placeholder={tr("search.placeholder", { count: skills.length.toLocaleString(locale) })}
            className="mono min-w-0 flex-1 basis-56 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm outline-none transition placeholder:text-zinc-400 focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-900 dark:placeholder:text-zinc-500 dark:focus:border-blue-500"
          />
          <div className="relative flex basis-60 items-center">
            <input
              type="text"
              list="skill-repo-list"
              aria-label="Filter by repository or provider"
              value={repoQuery}
              onChange={(e) => {
                setRepoQuery(e.target.value);
                setLimit(PAGE);
              }}
              placeholder={{
                ko: "레포·공급자 필터 (예: anthropics, ECC)",
                en: "Filter by repo/provider (e.g. anthropics, ECC)",
                ja: "リポジトリ絞り込み (anthropics, ECC)",
                zh: "按仓库/来源筛选 (如 anthropics, ECC)",
              }[locale]}
              className="mono w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 pr-7 text-xs outline-none transition placeholder:text-zinc-400 focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-900 dark:placeholder:text-zinc-500 dark:focus:border-blue-500"
            />
            {repoQuery && (
              <button
                type="button"
                aria-label="Clear repository filter"
                onClick={() => {
                  setRepoQuery("");
                  setLimit(PAGE);
                }}
                className="absolute right-2.5 text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                ✕
              </button>
            )}
            <datalist id="skill-repo-list">
              {repoOptions.map((opt) => (
                <option key={opt} value={opt} />
              ))}
            </datalist>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            onClick={() => {
              setQuickFilter("all");
              setLimit(PAGE);
            }}
            className={`rounded-full px-2.5 py-0.5 text-xs transition ${
              quickFilter === "all"
                ? "bg-blue-600 text-white"
                : "bg-zinc-200 text-zinc-600 hover:bg-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            }`}
          >
            {tr("search.all")}
          </button>
          <button
            onClick={() => {
              setQuickFilter((f) => (f === "updated" ? "all" : "updated"));
              setLimit(PAGE);
            }}
            className={`rounded-full px-2.5 py-0.5 text-xs transition ${
              quickFilter === "updated"
                ? "bg-emerald-600 text-white"
                : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
            }`}
          >
            ✨ {tr("search.updatedToday", { count: updatedTodayCount.toLocaleString(locale) })}
          </button>
          <button
            onClick={() => {
              setQuickFilter((f) => (f === "official" ? "all" : "official"));
              setLimit(PAGE);
            }}
            className={`rounded-full px-2.5 py-0.5 text-xs transition ${
              quickFilter === "official"
                ? "bg-indigo-600 text-white"
                : "bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
            }`}
          >
            🏛 {tr("search.official", { count: officialCount.toLocaleString(locale) })}
          </button>
          <button
            onClick={() => {
              setQuickFilter((f) => (f === "featured" ? "all" : "featured"));
              setLimit(PAGE);
            }}
            className={`rounded-full px-2.5 py-0.5 text-xs transition ${
              quickFilter === "featured"
                ? "bg-amber-600 text-white"
                : "bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/60"
            }`}
          >
            ⭐ {tr("search.featured", { count: featuredCount.toLocaleString(locale) })}
          </button>
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          {tr("search.results", { count: filtered.length.toLocaleString(locale) })}
          {filtered.length > visible.length &&
            ` · ${tr("search.showing", { shown: visible.length.toLocaleString(locale) })}`}{" "}
          {selected.size > 0 && (
            <span className="text-blue-600 dark:text-blue-400">
              · {tr("search.selected", { count: selected.size })}
            </span>
          )}
          {aiKeywords.length > 0 && (
            <span className="text-violet-600 dark:text-violet-400">
              · {tr("search.aiActive", { count: aiKeywords.length })}
            </span>
          )}
        </p>
      </div>

      {/* 카드 그리드 */}
      {visible.length === 0 ? (
        <p className="py-20 text-center text-sm text-zinc-500 dark:text-zinc-400">
          {tr("search.noResults", { query: q })}
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((s) => (
            <div
              key={s.id}
              onClick={() => setDetail(s)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && setDetail(s)}
              className={`group flex cursor-pointer flex-col rounded-lg border bg-white p-4 transition dark:bg-zinc-900 ${
                selected.has(s.id)
                  ? "border-blue-500 ring-1 ring-blue-500"
                  : "border-zinc-200 hover:border-blue-400 hover:shadow-sm dark:border-zinc-800 dark:hover:border-blue-500"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <h3 className="truncate text-sm font-semibold group-hover:text-blue-600 dark:group-hover:text-blue-400">
                      {s.name}
                    </h3>
                    {s.isOfficial && (
                      <span className="shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                        {tr("badge.official")}
                      </span>
                    )}
                    {!s.isOfficial && s.isFeatured && (
                      <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                        {tr("badge.featured")}
                      </span>
                    )}
                    {s.isUpdatedToday && (
                      <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                        {tr("badge.updatedToday")}
                      </span>
                    )}
                  </div>
                  <p className="mono mt-0.5 truncate text-[11px] text-zinc-400 dark:text-zinc-500">
                    {s.id} · {s.author}
                  </p>
                </div>
                <Checkbox checked={selected.has(s.id)} onChange={() => toggleSelect(s)} />
              </div>
              <p className="mt-2 line-clamp-2 flex-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                {localizedDescription(s, locale)}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-1">
                {s.targets.map((t) => (
                  <span
                    key={t}
                    className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                  >
                    {t}
                  </span>
                ))}
                {s.tags.slice(0, 2).map((t) => (
                  <span
                    key={t}
                    className="mono truncate rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                  >
                    {t}
                  </span>
                ))}
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <CopyButton
                  command={`npx @skillbrew/cli add ${s.id} --target ${s.targets[0]}`}
                />
                <a
                  href={s.repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="mono rounded border border-blue-200/80 bg-blue-50/70 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 transition hover:underline dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300"
                >
                  {repoLabel(s.repoUrl) || s.author} / {{ ko: "스킬", en: "Skill", ja: "スキル", zh: "技能" }[locale]} ↗
                </a>
              </div>
            </div>
          ))}
        </div>
      )}

      {filtered.length > visible.length && (
        <div className="mt-6 text-center">
          <button
            onClick={() => setLimit(limit + PAGE * 2)}
            className="mono rounded-lg border border-zinc-300 px-6 py-2 text-sm transition hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            {tr("search.loadMore", { count: (filtered.length - visible.length).toLocaleString(locale) })}
          </button>
        </div>
      )}

      {/* 선택 바 */}
      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-zinc-700 dark:bg-zinc-900/95">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <span className="text-sm">
              <b className="text-blue-600 dark:text-blue-400">
                {selected.size}개
              </b>{" "}
              스킬 선택됨
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => setSelected(new Map())}
                className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs transition hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800"
              >
                선택 해제
              </button>
              <button
                onClick={() => setShowGenerator(true)}
                className="rounded-md bg-blue-600 px-4 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700"
              >
                ⚡ 설치 명령어 생성
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 생성 패널 */}
      {showGenerator && (
        <GeneratePanel
          selected={[...selected.values()]}
          onClose={() => setShowGenerator(false)}
        />
      )}

      {/* 카드 상세 모달 */}
      {detail && <SkillDetailModal skill={detail} onClose={() => setDetail(null)} />}
      {/* 대화형 검색 도우미 (플로팅 챗 창) */}
      <HelpAssistant
        onKeywords={(kws) => {
          setAiKeywords(kws);
          setLimit(PAGE);
        }}
      />
    </section>
  );
}
