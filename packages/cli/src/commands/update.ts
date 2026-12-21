import { fail } from "@skillbrew/registry/v2";
import { refresh, selectRegistry, type ReadOptions } from "../lib/remote.js";
import { updateChannel, updateStaticCatalog } from "../engine/catalog.js";
import type { Context } from "../engine/transaction.js";

const KIND_LABELS: Record<string, string> = {
  skill: "skills",
  agent: "agents",
  rule: "rules",
  command: "commands",
  hook: "hooks",
  mcp: "MCP",
  bundle: "bundles",
  profile: "profiles",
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
  const lines = [dryRun ? "✓ Catalog update preview (--dry-run)" : "✓ Catalog index updated"];
  if (res.catalog !== undefined) {
    const order = ["skill", "agent", "rule", "command", "hook", "mcp", "bundle", "profile"];
    const breakdown = res.byKind
      ? order
          .filter((k) => (res.byKind?.[k] ?? 0) > 0)
          .map((k) => `${res.byKind![k].toLocaleString()} ${KIND_LABELS[k] ?? k}`)
          .join(" · ")
      : "";
    lines.push(`- Unified catalog: ${res.catalog.toLocaleString()}${breakdown ? ` (${breakdown})` : ""}`);
  }
  if (res.skills !== undefined) {
    lines.push(`- Legacy skills: ${res.skills.toLocaleString()}`);
  }
  if (res.releases !== undefined) {
    lines.push(`- Hosted releases: ${res.releases.toLocaleString()} (withdrawn ${(res.withdrawn ?? 0).toLocaleString()})`);
  }
  lines.push("- Installed packages: unchanged (run `skillbrew upgrade` to upgrade installed items)");
  return lines.join("\n");
}
