import { fail } from "@skillbrew/registry/v2";
import { refresh, selectRegistry, type ReadOptions } from "../lib/remote.js";
import { updateChannel, updateStaticCatalog } from "../engine/catalog.js";
import type { Context } from "../engine/transaction.js";

const KIND_LABELS: Record<string, string> = {
  skill: "스킬",
  agent: "에이전트",
  rule: "규칙",
  command: "명령",
  hook: "훅",
  mcp: "MCP",
  bundle: "번들",
  profile: "프로필",
};

export async function update(ctx: Context, opts: ReadOptions & { url?: string; hostedOnly?: boolean; legacyOnly?: boolean }) {
  if (opts.offline) fail("OFFLINE", "Update requires network");
  if (opts.hostedOnly && (opts.url || opts.legacyOnly)) fail("INPUT", "Choose one registry");
  const fetchHosted = !opts.legacyOnly && !opts.url;
  const hosted = fetchHosted ? await updateChannel(ctx, !opts.dryRun) : undefined;
  const catalogItems = fetchHosted ? await updateStaticCatalog(ctx, !opts.dryRun).catch(() => undefined) : undefined;
  const skills = opts.hostedOnly ? undefined : (await refresh(opts.url, opts)).skills.length;
  if (opts.url && !opts.dryRun) selectRegistry(opts.url);

  let byKind: Record<string, number> | undefined;
  if (catalogItems) {
    byKind = {};
    for (const item of catalogItems) {
      byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;
    }
  }

  return {
    skills,
    catalog: catalogItems?.length,
    byKind,
    releases: hosted?.releases.length,
    withdrawn: hosted?.withdrawn.length,
    installations: "unchanged",
  };
}

export function formatUpdate(res: Awaited<ReturnType<typeof update>>, dryRun = false): string {
  const lines = [dryRun ? "✓ 카탈로그 업데이트 미리보기 (--dry-run)" : "✓ 카탈로그 인덱스 업데이트 완료"];
  if (res.catalog !== undefined) {
    const order = ["skill", "agent", "rule", "command", "hook", "mcp", "bundle", "profile"];
    const breakdown = res.byKind
      ? order
          .filter((k) => (res.byKind?.[k] ?? 0) > 0)
          .map((k) => `${KIND_LABELS[k] ?? k} ${res.byKind![k].toLocaleString()}`)
          .join(" · ")
      : "";
    lines.push(`- 통합 카탈로그: ${res.catalog.toLocaleString()}개${breakdown ? ` (${breakdown})` : ""}`);
  }
  if (res.skills !== undefined) {
    lines.push(`- 레거시 스킬: ${res.skills.toLocaleString()}개`);
  }
  if (res.releases !== undefined) {
    lines.push(`- 호스팅 릴리스: ${res.releases.toLocaleString()}개 (중단 ${(res.withdrawn ?? 0).toLocaleString()}개)`);
  }
  lines.push("- 설치된 패키지: 변경 없음 (설치본 업그레이드는 `skillbrew upgrade` 사용)");
  return lines.join("\n");
}
