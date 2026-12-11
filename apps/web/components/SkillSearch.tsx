"use client";

import { useEffect, useMemo, useState } from "react";
import { AISearch } from "@/components/AISearch";

export interface SkillCard {
  id: string;
  name: string;
  description: string;
  /** 사전 번역된 한국어 요약 (없으면 description 표시) */
  descriptionKo?: string;
  /** 상세 설명 (커뮤니티 스킬은 대부분 없음) */
  longDescription?: string;
  tags: string[];
  version: string;
  author: string;
  targets: string[];
  repoUrl: string;
}

const PAGE = 48;

/** 지원 타깃 목록 (레지스트리 SUPPORTED_TARGETS 와 동기) */
const ALL_TARGETS = [
  "claude",
  "cursor",
  "windsurf",
  "codex",
  "kiro",
  "pi",
  "harness",
  "custom",
] as const;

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
      {copied ? "복사됨 ✓" : "npx 복사"}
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
  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onChange();
      }}
      aria-label={checked ? "선택 해제" : "선택"}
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
  const desc = skill.descriptionKo ?? skill.description;
  const isKo = skill.descriptionKo != null;
  const command = `npx @skpm/cli add ${skill.id} --target ${skill.targets[0]}`;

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
            <h3 className="text-base font-bold">{skill.name}</h3>
            <p className="mono mt-0.5 text-[11px] text-zinc-400 dark:text-zinc-500">
              {skill.id} · v{skill.version} · {skill.author}
            </p>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 text-zinc-400 transition hover:text-zinc-700 dark:hover:text-zinc-200"
            aria-label="닫기"
          >
            ✕
          </button>
        </div>

        {/* 설명 */}
        <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
          {desc}
        </p>
        {skill.longDescription && (
          <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            {skill.longDescription}
          </p>
        )}
        {isKo && (
          <p className="mt-2 text-[10px] text-zinc-400">
            🇰🇷 레지스트리에 사전 번역된 요약입니다. 영어 원문은 GitHub에서 확인할 수 있습니다.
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
            onClick={() => navigator.clipboard.writeText(command).catch(() => {})}
            className="mono shrink-0 rounded-md bg-zinc-800 px-2 py-1 text-xs text-zinc-300 transition hover:bg-zinc-700"
          >
            복사
          </button>
        </div>
        <p className="mt-1.5 text-[10px] text-zinc-400">
          다른 도구/전역 설치 등 모든 옵션은 카드의 ✓ 체크 후 <b>⚡ 설치 명령어 생성</b> 에서
          만들 수 있습니다.
        </p>

        {/* GitHub 링크 */}
        <a
          href={skill.repoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mono mt-4 block rounded-md border border-zinc-300 py-2 text-center text-xs text-zinc-600 transition hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          GitHub에서 SKILL.md 원문 보기 ↗
        </a>
        <p className="mt-2 text-center text-[10px] text-zinc-400">
          설치 전 원문을 확인하세요. 설치·사용에 따른 책임은 사용자 본인에게 있습니다.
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

  function commandFor(t: string): string {
    const needsForce = t !== "custom" && selected.some((s) => !s.targets.includes(t));
    return (
      `npx @skpm/cli add ${ids}` +
      ` --target ${t}` +
      (isGlobal ? " --global" : "") +
      (t === "custom" ? ` --dir ${dir}` : "") +
      (needsForce ? " --force" : "")
    );
  }

  const orderedTargets = ALL_TARGETS.filter((t) => targets.has(t));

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
            설치 명령어 생성{" "}
            <span className="font-normal text-zinc-400">
              ({selected.length}개 선택)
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
            타깃 도구{" "}
            <span className="font-normal text-zinc-400">
              (여러 개 선택 가능 — 각 타깃별 명령어가 생성됩니다)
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
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* 설치 범위 */}
        <div className="mt-4">
          <p className="mb-1.5 text-xs font-semibold">설치 범위</p>
          <div className="flex gap-1.5">
            <button
              onClick={() => setIsGlobal(false)}
              className={`flex-1 rounded-md px-3 py-2 text-xs transition ${
                !isGlobal
                  ? "bg-blue-600 text-white"
                  : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"
              }`}
            >
              📁 이 프로젝트에만
            </button>
            <button
              onClick={() => setIsGlobal(true)}
              className={`flex-1 rounded-md px-3 py-2 text-xs transition ${
                isGlobal
                  ? "bg-blue-600 text-white"
                  : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"
              }`}
            >
              🌐 전역 (모든 프로젝트)
            </button>
          </div>
          <p className="mt-1 text-[10px] text-zinc-400">
            {isGlobal
              ? "홈 디렉터리의 표준 경로(~/.claude/skills, ~/.pi/agent/skills 등)에 설치됩니다."
              : "현재 프로젝트 루트의 표준 경로(.claude/skills, .cursor/rules 등)에 설치됩니다."}
          </p>
        </div>

        {/* custom dir (custom 선택 시) */}
        {targets.has("custom") && (
          <div className="mt-4">
            <p className="mb-1.5 text-xs font-semibold">
              custom 기준 디렉터리{" "}
              {isGlobal && (
                <span className="font-normal text-amber-600">
                  (전역이므로 절대 경로)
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
              생성된 명령어{" "}
              <span className="font-normal text-zinc-400">
                ({orderedTargets.length}개 타깃)
              </span>
            </p>
            {orderedTargets.length > 1 && (
              <button
                onClick={() => copy(orderedTargets.map(commandFor).join("\n"), -1)}
                className="mono rounded border border-zinc-300 px-2 py-0.5 text-[10px] text-zinc-500 transition hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800"
              >
                {copiedIdx === -1 ? "복사됨 ✓" : "전체 복사"}
              </button>
            )}
          </div>

          {orderedTargets.length === 0 ? (
            <p className="rounded-md bg-zinc-50 p-3 text-xs text-zinc-500 dark:bg-zinc-800">
              타깃 도구를 하나 이상 선택하세요.
            </p>
          ) : (
            <div className="space-y-2">
              {orderedTargets.map((t, idx) => {
                const needsForce =
                  t !== "custom" && selected.some((s) => !s.targets.includes(t));
                return (
                  <div key={t}>
                    <div className="flex items-center gap-2 rounded-md bg-zinc-950 px-3 py-2 dark:bg-black">
                      <span className="mono w-14 shrink-0 text-[10px] text-zinc-500">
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
                        {copiedIdx === idx ? "✓" : "복사"}
                      </button>
                    </div>
                    {needsForce && (
                      <p className="mt-0.5 pl-1 text-[10px] text-amber-600 dark:text-amber-400">
                        ⚠️ {selected.filter((s) => !s.targets.includes(t)).length}개 스킬이
                        이 타깃을 공식 지원하지 않아 --force 가 포함되었습니다.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {orderedTargets.length > 0 && (
            <p className="mt-2 text-[10px] leading-relaxed text-zinc-400">
              명령어를 그대로 터미널에 붙여넣으면 설치됩니다. 설치 범위:{" "}
              {isGlobal ? "전역 (~)" : "현재 프로젝트"} · 여러 줄을 한 번에 붙여넣어도
              순서대로 실행됩니다.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function SkillSearch({ skills }: { skills: SkillCard[] }) {
  const [q, setQ] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<Map<string, SkillCard>>(new Map());
  const [showGenerator, setShowGenerator] = useState(false);
  // 한국어 기본 표시 (사전 번역된 descriptionKo, 없으면 영어 원문)
  const [ko, setKo] = useState(true);
  // AI 검색이 추출한 키워드 (검색창 입력과 별개로 OR 매칭)
  const [aiKeywords, setAiKeywords] = useState<string[]>([]);
  // 카드 클릭 시 열리는 상세 모달
  const [detail, setDetail] = useState<SkillCard | null>(null);

  const topTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of skills) {
      for (const t of s.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([t]) => t);
  }, [skills]);

  const filtered = useMemo(() => {
    const tokens = q.trim().split(/\s+/).filter(Boolean);
    const hasQuery = tokens.length > 0 || aiKeywords.length > 0;
    return skills.filter((s) => {
      if (tag && !s.tags.includes(tag)) return false;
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
  }, [skills, q, tag, aiKeywords]);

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
      <div className="sticky top-0 z-10 -mx-4 border-b border-zinc-200 bg-zinc-50/95 px-4 py-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setLimit(PAGE);
          }}
          placeholder={`${skills.length.toLocaleString()}개 스킬 검색… 한글도 됩니다 (예: 보안, 디버깅, 테스트)`}
          className="mono w-full rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm outline-none transition placeholder:text-zinc-400 focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-900 dark:placeholder:text-zinc-500 dark:focus:border-blue-500"
        />
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            onClick={() => {
              setTag(null);
              setLimit(PAGE);
            }}
            className={`rounded-full px-2.5 py-0.5 text-xs transition ${
              tag === null
                ? "bg-blue-600 text-white"
                : "bg-zinc-200 text-zinc-600 hover:bg-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            }`}
          >
            전체
          </button>
          {topTags.map((t) => (
            <button
              key={t}
              onClick={() => {
                setTag(tag === t ? null : t);
                setLimit(PAGE);
              }}
              className={`mono rounded-full px-2.5 py-0.5 text-xs transition ${
                tag === t
                  ? "bg-blue-600 text-white"
                  : "bg-zinc-200 text-zinc-600 hover:bg-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          {filtered.length.toLocaleString()}개 결과
          {filtered.length > visible.length &&
            ` · ${visible.length.toLocaleString()}개 표시 중`}{" "}
          {selected.size > 0 && (
            <span className="text-blue-600 dark:text-blue-400">
              · {selected.size}개 선택됨
            </span>
          )}
          {aiKeywords.length > 0 && (
            <span className="text-violet-600 dark:text-violet-400">
              · ✨ AI 키워드 {aiKeywords.length}개 적용 중
            </span>
          )}
        </p>
        {/* 한국어 / 원문 토글 */}
        <div className="mt-2 flex items-center gap-2">
          <button
            onClick={() => setKo(!ko)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
              ko
                ? "bg-violet-600 text-white"
                : "bg-violet-100 text-violet-700 hover:bg-violet-200 dark:bg-violet-950 dark:text-violet-300 dark:hover:bg-violet-900"
            }`}
          >
            {ko ? "🇰🇷 한국어 보기" : "🌐 영어 원문 보기"}
          </button>
          <span className="text-[10px] text-zinc-400">
            {ko
              ? "수집 시점에 사전 번역된 한국어 요약을 바로 표시합니다. 미번역 스킬은 영어 원문이 표시됩니다."
              : "GitHub 원문 기준 영어 설명을 표시합니다."}
          </span>
        </div>
      </div>

      {/* 카드 그리드 */}
      {visible.length === 0 ? (
        <p className="py-20 text-center text-sm text-zinc-500 dark:text-zinc-400">
          &quot;{q}&quot; 에 해당하는 스킬이 없습니다.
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
                  <h3 className="truncate text-sm font-semibold group-hover:text-blue-600 dark:group-hover:text-blue-400">
                    {s.name}
                  </h3>
                  <p className="mono mt-0.5 truncate text-[11px] text-zinc-400 dark:text-zinc-500">
                    {s.id} · {s.author}
                  </p>
                </div>
                <Checkbox checked={selected.has(s.id)} onChange={() => toggleSelect(s)} />
              </div>
              <p className="mt-2 line-clamp-2 flex-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                {ko ? (s.descriptionKo ?? s.description) : s.description}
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
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <CopyButton
                  command={`npx @skpm/cli add ${s.id} --target ${s.targets[0]}`}
                />
                <a
                  href={s.repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="mono text-[10px] text-zinc-400 transition hover:text-blue-500"
                >
                  GitHub 원문 ↗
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
            더 보기 ({(filtered.length - visible.length).toLocaleString()}개 남음)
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
    </section>
  );
}
