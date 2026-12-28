import { Channel, compareVersion, fail, keyOf, Version, type Kind, type Scope, type Target } from "@skillbrew/registry/v2";
import type { Context } from "../engine/transaction.js";
import { createResolver } from "../engine/resolver.js";
import type { Operation } from "../engine/planner.js";
import { detectAgents } from "./init.js";
import { list } from "./list.js";
import { recommend, type Recommendation } from "./recommend.js";
import { applySelection, type ApplyOptions } from "./upgrade.js";

const DEFAULT_KINDS: Kind[] = ["skill", "agent", "mcp"];

export interface AutoOptions extends ApplyOptions {
  apply?: boolean;
  global?: boolean;
  project?: boolean;
  targets?: Target[];
  channel?: string;
  kinds?: Kind[];
  limit?: number;
  upgrade?: boolean;
  recommend?: boolean;
  offline?: boolean;
  online?: boolean;
}

export interface AutoUpgradeCandidate {
  ref: string;
  kind: Kind;
  from: string;
  to: string;
  target: Target;
}

export interface AutoSkippedItem {
  ref: string;
  kind: Kind;
  reason: string;
}

export interface AutoResult {
  scope: Scope;
  targets: Target[];
  channel: Channel;
  applied: boolean;
  recommended: Recommendation[];
  installs: Recommendation[];
  upgrades: AutoUpgradeCandidate[];
  skipped: AutoSkippedItem[];
  plan?: Awaited<ReturnType<typeof applySelection>>;
}

export async function autoSetup(ctx: Context, opts: AutoOptions = {}): Promise<AutoResult> {
  const scope: Scope = opts.global ? "global" : "project";
  const channel = Channel.parse(opts.channel ?? "stable");
  const kinds = opts.kinds?.length ? opts.kinds : DEFAULT_KINDS;
  const kindSet = new Set(kinds);
  const limit = opts.limit ?? 10;
  if (!Number.isSafeInteger(limit) || limit < 1) {
    fail("INPUT", "Positive --limit required");
  }

  let targets = opts.targets?.length
    ? opts.targets
    : detectAgents(ctx[scope], scope === "global");
  if (!targets.length) targets = ["claude"];

  const includeRecommend = opts.recommend !== false;
  const includeUpgrade = opts.upgrade !== false;
  const dryRun = Boolean(opts.dryRun || !opts.apply);

  const resolver = createResolver(ctx, {
    dryRun,
    offline: opts.offline,
    online: opts.online,
  });

  const rawRecommended = includeRecommend
    ? (await recommend(ctx, { project: scope === "project", global: scope === "global" }))
        .filter(item => kindSet.has(item.kind) && item.installRoute !== "catalog")
    : [];

  // Ensure MCP recommendations are not crowded out by skills when limit is tight.
  let recommended: Recommendation[] = [];
  if (kindSet.has("mcp") && rawRecommended.some(item => item.kind === "mcp") && rawRecommended.length > limit) {
    const mcpQuota = Math.min(3, Math.max(1, Math.floor(limit / 3)));
    const picked = new Set<string>();
    const mcpPicks = rawRecommended.filter(item => item.kind === "mcp").slice(0, mcpQuota);
    for (const item of mcpPicks) picked.add(item.installRef);
    const otherPicks = rawRecommended
      .filter(item => !picked.has(item.installRef))
      .slice(0, Math.max(0, limit - mcpPicks.length));
    for (const item of otherPicks) picked.add(item.installRef);
    recommended = rawRecommended.filter(item => picked.has(item.installRef));
  } else {
    recommended = rawRecommended.slice(0, limit);
  }

  const installs = recommended.filter(item => !item.installed);

  const upgrades: AutoUpgradeCandidate[] = [];
  if (includeUpgrade) {
    let installedEntries: ReturnType<typeof list> = [];
    try {
      installedEntries = list(ctx, undefined, scope, targets);
    } catch {
      installedEntries = [];
    }
    if (installedEntries.length > 0) {
      const available = await resolver.list(channel);
      const latestByRef = new Map<string, string>();
      for (const candidate of available) {
        latestByRef.set(keyOf(candidate.manifest), candidate.manifest.version);
      }
      for (const entry of installedEntries) {
        if (!kindSet.has(entry.kind)) continue;
        const ref = `${entry.source}:${entry.kind}:${entry.id}`;
        const latest = latestByRef.get(ref);
        if (
          latest &&
          Version.safeParse(latest).success &&
          Version.safeParse(entry.version).success &&
          compareVersion(latest, entry.version) > 0
        ) {
          upgrades.push({
            ref,
            kind: entry.kind,
            from: entry.version,
            to: latest,
            target: entry.target,
          });
        }
      }
    }
  }

  const ops: Operation[] = [];
  for (const item of installs) {
    for (const target of targets) {
      if (item.kind !== "skill" && !item.targets.includes(target) && target !== "custom") continue;
      ops.push({
        ref: item.installRef,
        target,
        scope,
        action: "add",
        kind: item.kind,
        channel,
      });
    }
  }
  for (const up of upgrades) {
    ops.push({
      ref: up.ref,
      target: up.target,
      scope,
      action: "upgrade",
      kind: up.kind,
      channel,
    });
  }

  const skipped: AutoSkippedItem[] = [];
  let plan: Awaited<ReturnType<typeof applySelection>> | undefined;
  if (ops.length > 0) {
    try {
      plan = await applySelection(ctx, ops, resolver.resolve, {
        ...opts,
        dryRun,
      });
    } catch (err) {
      if (!opts.offline) throw err;
      // 오프라인 미리보기에서는 미캐시 항목 때문에 전체 자동 구성을 실패시키지 않고 skipped로 분리 보고한다.
      const reason = err instanceof Error ? err.message : String(err);
      for (const op of ops) {
        skipped.push({ ref: op.ref, kind: op.kind, reason });
      }
    }
  }

  return {
    scope,
    targets,
    channel,
    applied: Boolean(opts.apply && !opts.dryRun && plan),
    recommended,
    installs,
    upgrades,
    skipped,
    plan,
  };
}

export function formatAutoSummary(result: AutoResult): string {
  const lines = [
    `Skillbrew auto (${result.channel}, ${result.scope}) -> targets: ${result.targets.join(", ")}`,
    `상태: ${result.applied ? "적용 완료" : "미리보기 (--apply로 적용)"}`,
    `추천 후보: ${result.recommended.length}개 | 신규 설치 대상: ${result.installs.length}개 | 안정 업그레이드 대상: ${result.upgrades.length}개`,
  ];

  if (result.installs.length > 0) {
    lines.push("\n신규 설치 후보:");
    for (const item of result.installs) {
      lines.push(`  - [${item.kind}] ${item.installRef} (${item.installRoute}, v${item.version}) — ${item.reasons.join(", ")}`);
    }
  }

  if (result.upgrades.length > 0) {
    lines.push("\n안정 버전 업그레이드 후보:");
    for (const up of result.upgrades) {
      lines.push(`  - [${up.kind}] ${up.ref} (${up.target}): ${up.from} → ${up.to}`);
    }
  }

  if (result.skipped.length > 0) {
    lines.push(`\n오프라인/미해결로 건너뛴 항목: ${result.skipped.length}개 (온라인으로 재실행하면 계획에 포함됩니다)`);
  }

  if (result.installs.length === 0 && result.upgrades.length === 0) {
    lines.push("추가 설치하거나 업그레이드할 항목이 없습니다.");
  } else if (!result.applied && result.plan?.planId) {
    lines.push(`\n적용 명령: skillbrew auto --${result.scope} --target ${result.targets.join(",")} --apply --expected ${result.plan.planId}`);
  }

  return lines.join("\n");
}
