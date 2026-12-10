import { getSkills } from "@/lib/registry";
import { SkillSearch, type SkillCard } from "@/components/SkillSearch";
import { CopyCommand } from "@/components/CopyCommand";

export const dynamic = "force-static";

export default function Home() {
  const skills = getSkills();
  const cards: SkillCard[] = skills.map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    descriptionKo: s.descriptionKo,
    tags: s.tags,
    version: s.version,
    author: s.author,
    targets: s.targets,
    repoUrl: s.repoUrl,
  }));

  return (
    <div className="pt-12">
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
        <div className="mx-auto mt-6 max-w-xl">
          <CopyCommand skillId="<skill-id>" targets={["claude", "cursor"]} />
        </div>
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
    </div>
  );
}
