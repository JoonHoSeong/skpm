import { getRegistry } from "@/lib/registry";
import { SUPPORTED_TARGETS } from "@skillbrew/registry";
import type { SkillCard } from "@/components/SkillSearch";
import { HomeContent } from "@/components/HomeContent";

export const dynamic = "force-static";

function isUpdatedWithinSyncDay(skillUpdatedAt: string | undefined, registryUpdatedAt: string): boolean {
  if (!skillUpdatedAt) return false;
  if (skillUpdatedAt.slice(0, 10) === registryUpdatedAt.slice(0, 10)) return true;
  const diff = Date.parse(registryUpdatedAt) - Date.parse(skillUpdatedAt);
  return Number.isFinite(diff) && diff >= 0 && diff <= 86_400_000;
}

/**
 * 서버 컴포넌트 — 레지스트리 데이터를 읽어 통계/카드를 계산해 클라이언트에 전달
 * (번역은 HomeContent의 I18n 컨텍스트에서 처리)
 */
export default function Home() {
  const { skills, updatedAt: registryUpdatedAt } = getRegistry();

  const cards: SkillCard[] = skills.map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    descriptionKo: s.descriptionKo,
    descriptionJa: s.descriptionJa,
    descriptionZh: s.descriptionZh,
    longDescription: s.longDescription,
    tags: s.tags,
    version: s.version,
    author: s.author,
    targets: s.targets,
    repoUrl: s.repoUrl,
    updatedAt: s.updatedAt,
    isUpdatedToday: isUpdatedWithinSyncDay(s.updatedAt, registryUpdatedAt),
  }));

  const stats = {
    skillCount: skills.length,
    koreanPercent: Math.round(
      (skills.filter((s) => s.descriptionKo).length / skills.length) * 100
    ),
    categories: new Set(skills.flatMap((s) => s.tags)).size,
    sources: new Set(skills.filter((s) => s.source !== "curated").map((s) => s.source)).size,
    targets: SUPPORTED_TARGETS.filter((t) => t !== "custom").length,
    registryUpdatedAt,
    updatedTodayCount: cards.filter((c) => c.isUpdatedToday).length,
  };

  return <HomeContent cards={cards} stats={stats} />;
}
