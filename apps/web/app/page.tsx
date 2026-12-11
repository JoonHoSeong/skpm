import { getSkills } from "@/lib/registry";
import { SUPPORTED_TARGETS } from "@skpm/registry";
import { SkillSearch, type SkillCard } from "@/components/SkillSearch";
import { StatsBar } from "@/components/StatsBar";

export const dynamic = "force-static";

export default function Home() {
  const skills = getSkills();
  const cards: SkillCard[] = skills.map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    descriptionKo: s.descriptionKo,
    longDescription: s.longDescription,
    tags: s.tags,
    version: s.version,
    author: s.author,
    targets: s.targets,
    repoUrl: s.repoUrl,
  }));

  // 통계
  const koCount = skills.filter((s) => s.descriptionKo).length;
  const verifiedSources = new Set(skills.filter((s) => s.source !== "curated").map((s) => s.source)).size;
  const installableTargets = SUPPORTED_TARGETS.filter((t) => t !== "custom").length;
  const categories = new Set(skills.flatMap((s) => s.tags)).size;

  return (
    <div className="pt-8">
      {/* 상단 통계 바 (클릭하면 설명 펼침) */}
      <StatsBar
        items={[
          { label: "수집된 스킬", value: skills.length.toLocaleString() + "개", tip: "검증된 GitHub 출처에서 자동 수집한 스킬 수입니다. awesome 큐레이션 리스트와 공식 레포를 매주 자동으로 훑어 새 스킬을 추가합니다." },
          { label: "한국어 요약", value: Math.round((koCount / skills.length) * 100) + "%", tip: "카드 설명이 한국어로 번역된 스킬의 비율입니다. 수집 시점에 사전 번역되어 바로 표시됩니다." },
          { label: "카테고리", value: categories + "종", tip: "스킬이 태그로 분류된 주제의 수입니다. 보안, 테스트, 디자인, 데이터, 과학 등의 카테고리가 있으며 검색창 아래 칩으로 필터링할 수 있습니다." },
          { label: "검증된 출처", value: verifiedSources + "곳", tip: "스킬을 수집한 GitHub 출처의 수입니다. awesome 리스트, 공식 레포(Anthropic, NVIDIA 등)만 등록해 두었으며, 매주 자동으로 동기화됩니다." },
          { label: "설치 가능 도구", value: installableTargets + "종", tip: "claude, cursor, windsurf, codex, kiro, pi, harness — 도구별 표준 경로에 자동 설치됩니다. 설치 명령어는 카드 선택 후 생성할 수 있습니다." },
          { label: "이용 요금", value: "무료", tip: "오픈소스 프로젝트로 모든 기능이 무료입니다. 레지스트리는 매주 자동으로 업데이트됩니다." },
        ]}
      />

      {/* 히어로 */}
      <section className="pb-10 text-center">
        <h1 className="mono text-4xl font-black tracking-tight">
          <span className="text-blue-600 dark:text-blue-400">skpm</span>
        </h1>
        <p className="mt-3 text-lg text-zinc-600 dark:text-zinc-300">
          AI 에이전트 스킬 패키지 매니저
        </p>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          {skills.length.toLocaleString()}개의 스킬을 검색하고, 원문을 확인하고,
          한 줄로 설치하세요.
        </p>
      </section>

      {/* 메타 스킬 설치 가이드 배너 */}
      <section className="mb-8 rounded-xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-900 dark:bg-blue-950/40">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-sm font-bold text-blue-900 dark:text-blue-200">
              🤖 AI 에이전트 사용자라면 — 메타 스킬을 설치하세요
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-blue-800 dark:text-blue-300">
              이 스킬을 에이전트에게 주면, 사용자 요청만으로{" "}
              <code className="mono">search → info → 승인 → add</code>{" "}
              워크플로우를 스스로 수행합니다.
            </p>
          </div>
          <a
            href="https://github.com/joonhoseong/skpm/tree/main/packages/meta-skill"
            className="mono shrink-0 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-blue-700"
          >
            메타 스킬 가이드 →
          </a>
        </div>
      </section>

      {/* 검색 + 카드 그리드 */}
      <SkillSearch skills={cards} />

      {/* 책임 고지 */}
      <p className="mt-12 border-t border-zinc-200 pt-6 text-center text-[11px] leading-relaxed text-zinc-400 dark:border-zinc-800">
        ⚠️ 이 레지스트리의 스킬은 커뮤니티 및 제3자가 작성한 것으로, skpm은 원본 저장소의
        파일을 그대로 전달합니다. 설치 전 반드시 GitHub에서 원문(SKILL.md)을 확인하시고,{" "}
        <b className="text-zinc-500 dark:text-zinc-300">
          스킬의 선택과 설치·사용에 따른 책임은 사용자 본인에게 있습니다.
        </b>
      </p>
    </div>
  );
}
