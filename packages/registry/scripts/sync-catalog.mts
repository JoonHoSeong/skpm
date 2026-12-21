import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  canonical,
  Definition,
  Manifest,
  normalizeId,
  parseAgent,
  release,
  sha,
  SUPPORTED_TARGETS,
  Trust,
} from "../src/v2";

interface CatalogSource {
  id: string;
  repo: string;
  branch: string;
  type: "ecc-repo" | "voltagent-agents" | "mcp-official" | "claude-plugins" | "cursorrules" | "agency-agents" | "remote-mcp-list";
  license: string;
  perItemLicense?: boolean;
}

function detectPermissiveLicense(text: string): string | null {
  if (/Apache License[\s\S]{0,80}Version 2\.0/i.test(text)) return "Apache-2.0";
  if (/MIT License|Permission is hereby granted, free of charge/i.test(text)) return "MIT";
  if (/BSD 3-Clause|BSD-3-Clause/i.test(text)) return "BSD-3-Clause";
  if (/BSD 2-Clause|BSD-2-Clause/i.test(text)) return "BSD-2-Clause";
  if (/ISC License/i.test(text)) return "ISC";
  if (/CC0 1\.0|Creative Commons Zero/i.test(text)) return "CC0-1.0";
  return null;
}

const HOOK_EVENTS = new Set([
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "UserPromptSubmit",
  "PreCompact",
  "SessionStart",
  "Stop",
  "SessionEnd",
]);

const sourcesPath = new URL("../catalog-sources.json", import.meta.url);
const eccStarterPath = new URL("../src/ecc-selected.json", import.meta.url);
const catalogPath = new URL("../catalog.json", import.meta.url);
const webPublicCatalogPath = new URL("../../../apps/web/public/catalog.json", import.meta.url);

const { sources } = JSON.parse(readFileSync(sourcesPath, "utf8")) as { sources: CatalogSource[] };
const existingStarter = JSON.parse(readFileSync(eccStarterPath, "utf8")) as Array<Record<string, unknown>>;
const existingCatalog: Manifest[] = existsSync(catalogPath)
  ? (JSON.parse(readFileSync(catalogPath, "utf8")) as { items?: Manifest[] }).items ?? []
  : [];

const token = process.env.GITHUB_TOKEN;
const ghHeaders: Record<string, string> = {
  "User-Agent": "skillbrew-sync/1.0",
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
};

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: ghHeaders });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { ...ghHeaders, Accept: "application/vnd.github+json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return (await res.json()) as T;
}

async function fetchTree(repo: string, branch: string): Promise<string[]> {
  const data = await fetchJson<{ tree: Array<{ path: string; type: string }> }>(
    `https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`
  );
  return data.tree.filter((n) => n.type === "blob").map((n) => n.path);
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

const results = new Map<string, Manifest>();
const starterKeep = new Map<string, Definition>();
const skipped: string[] = [];

function addEntry(raw: Record<string, unknown>, label: string, keepStarter = false) {
  try {
    const def = Definition.parse(raw);
    const manifest = release(def);
    const key = `${manifest.source}:${manifest.kind}:${manifest.id}`;
    if (!results.has(key)) results.set(key, manifest);
    if (keepStarter) starterKeep.set(key, def);
  } catch (e) {
    skipped.push(`${label}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
  }
}

// Preserve starter django-reviewer & django-patterns in ecc-selected.json
for (const item of existingStarter) {
  if (item.source === "ecc" && (item.id === "django-patterns" || item.id === "django-reviewer")) {
    addEntry(item, `starter:${String(item.id)}`, true);
  }
}

function addMcp(
  source: string,
  license: string,
  author: string,
  upstream: string,
  rawId: string,
  config: { command?: string; args?: string[]; url?: string; type?: string; env?: Record<string, string> | string[]; description?: string },
  licenseText: string,
  note: string
) {
  const id = normalizeId(rawId);
  const envKeys = Array.isArray(config.env) ? config.env : Object.keys(config.env ?? {});
  const spec = config.command
    ? Trust.parse({ command: config.command, args: config.args ?? [], env: envKeys, transport: "stdio" })
    : config.url?.startsWith("https://")
      ? Trust.parse({
          url: config.url,
          transport: config.type === "sse" ? "sse" : "http",
          env: envKeys,
        })
      : null;
  if (!spec) return;
  const files = { "mcp.json": canonical(spec), LICENSE: licenseText };
  addEntry(
    {
      source,
      kind: "mcp",
      id,
      author,
      description: (config.description ?? `MCP server: ${rawId}`).slice(0, 240),
      version: "1.0.0",
      license,
      upstream,
      revision: sha(canonical(files)),
      targets: ["claude"],
      files,
      notes: note,
    },
    note
  );
}

async function syncEcc(src: CatalogSource) {
  const rawBase = `https://raw.githubusercontent.com/${src.repo}/${src.branch}`;
  const blobBase = `https://github.com/${src.repo}/blob/${src.branch}`;
  const tree = await fetchTree(src.repo, src.branch);
  const licenseText = await fetchText(`${rawBase}/LICENSE`);
  const author = /Copyright.*?\d{4}\s+([^\n]+)/i.exec(licenseText)?.[1]?.trim() ?? "Affaan Mustafa";

  const agentFiles = tree.filter((p) => /^agents\/[^/]+\.md$/i.test(p) && !/\/README\.md$/i.test(p));
  const ruleFiles = tree.filter((p) => /^rules\/.+\.md$/i.test(p) && !/\/README\.md$/i.test(p));
  const cmdFiles = tree.filter((p) => /^commands\/[^/]+\.md$/i.test(p) && !/\/README\.md$/i.test(p));

  await mapLimit(agentFiles, 12, async (rel) => {
    try {
      const content = await fetchText(`${rawBase}/${rel}`);
      const parsed = parseAgent(content);
      const id = normalizeId(rel.slice("agents/".length));
      if (parsed.name !== id) return;
      const portable = !parsed.restricted && !parsed.model && parsed.tools.length === 0 && parsed.extra.length === 0;
      const files = { "AGENT.md": content, LICENSE: licenseText };
      addEntry(
        {
          source: src.id,
          kind: "agent",
          id,
          author,
          description: parsed.description,
          version: "1.0.0",
          license: src.license,
          upstream: id === "django-reviewer" ? "https://github.com/affaan-m/ECC" : `${blobBase}/${rel}`,
          revision: sha(canonical(files)),
          targets: portable ? ["claude", "codex", "opencode"] : ["claude"],
          permissions: parsed.tools.map((t) => "allow:" + t),
          files,
          notes: `ECC / ${rel}`,
        },
        rel,
        id === "django-reviewer"
      );
    } catch (e) {
      skipped.push(`${rel}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  });

  for (const [kind, paths, fileKey] of [
    ["rule", ruleFiles, "RULE.md"],
    ["command", cmdFiles, "COMMAND.md"],
  ] as const) {
    const prefix = kind + "s/";
    await mapLimit(paths, 12, async (rel) => {
      try {
        const content = await fetchText(`${rawBase}/${rel}`);
        const id = normalizeId(rel.slice(prefix.length));
        const heading = /^#\s+(.+)$/m.exec(content)?.[1]?.trim() ?? id;
        const files = { [fileKey]: content, LICENSE: licenseText };
        addEntry(
          {
            source: src.id,
            kind,
            id,
            author,
            description: heading.slice(0, 240),
            version: "1.0.0",
            license: src.license,
            upstream: id === "django-reviewer" ? "https://github.com/affaan-m/ECC" : `${blobBase}/${rel}`,
            revision: sha(canonical(files)),
            targets: ["claude"],
            files,
            notes: `ECC / ${rel}`,
          },
          rel
        );
      } catch (e) {
        skipped.push(`${rel}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
      }
    });
  }

  if (tree.includes("hooks/hooks.json")) {
    const hookData = JSON.parse(await fetchText(`${rawBase}/hooks/hooks.json`)) as {
      hooks?: Record<string, Array<{ matcher?: string; hooks?: Array<{ command?: string }> }>>;
    };
    for (const [event, groups] of Object.entries(hookData.hooks ?? {})) {
      if (!HOOK_EVENTS.has(event) || !Array.isArray(groups)) continue;
      for (const group of groups) {
        for (const h of group.hooks ?? []) {
          const matches = [...(h.command ?? "").matchAll(/(scripts\/hooks\/[a-zA-Z0-9_.-]+\.js)/g)];
          if (!matches.length) continue;
          const script = matches[matches.length - 1][1];
          const rawId = `${event}-${script.split("/").pop()!.replace(/\.js$/, "")}`;
          try {
            const id = normalizeId(rawId);
            const spec = Trust.parse({
              command: "node",
              args: [script],
              env: [],
              event,
              ...(group.matcher && /^[A-Za-z|*]{1,80}$/.test(group.matcher) ? { matcher: group.matcher } : {}),
            });
            const files = { "hook.json": canonical(spec), LICENSE: licenseText };
            addEntry(
              {
                source: src.id,
                kind: "hook",
                id,
                author,
                description: `ECC ${event} hook (${script})`,
                version: "1.0.0",
                license: src.license,
                upstream: `${blobBase}/hooks/hooks.json`,
                revision: sha(canonical(files)),
                targets: ["claude"],
                files,
                notes: `ECC / hooks/hooks.json#${rawId}`,
              },
              `hooks/hooks.json#${rawId}`
            );
          } catch (e) {
            skipped.push(`hooks/hooks.json#${rawId}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
          }
        }
      }
    }
  }

  if (tree.includes("mcp-configs/mcp-servers.json")) {
    const mcpData = JSON.parse(await fetchText(`${rawBase}/mcp-configs/mcp-servers.json`)) as {
      mcpServers?: Record<string, Record<string, unknown>>;
    };
    for (const [rawId, config] of Object.entries(mcpData.mcpServers ?? {})) {
      try {
        addMcp(
          src.id,
          src.license,
          author,
          `${blobBase}/mcp-configs/mcp-servers.json`,
          rawId,
          config as Parameters<typeof addMcp>[5],
          licenseText,
          `ECC / mcp-configs/mcp-servers.json#${rawId}`
        );
      } catch (e) {
        skipped.push(`mcp-configs/mcp-servers.json#${rawId}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
      }
    }
  }
}

async function syncVoltAgent(src: CatalogSource) {
  const rawBase = `https://raw.githubusercontent.com/${src.repo}/${src.branch}`;
  const blobBase = `https://github.com/${src.repo}/blob/${src.branch}`;
  const tree = await fetchTree(src.repo, src.branch);
  const licenseText = await fetchText(`${rawBase}/LICENSE`);
  const mdFiles = tree.filter((p) => /^categories\/[^/]+\/[^/]+\.md$/i.test(p) && !/\/README\.md$/i.test(p));

  await mapLimit(mdFiles, 12, async (rel) => {
    try {
      const content = await fetchText(`${rawBase}/${rel}`);
      const parsed = parseAgent(content);
      const id = normalizeId(rel.split("/").pop()!);
      if (parsed.name !== id) return;
      const portable = !parsed.restricted && !parsed.model && parsed.tools.length === 0 && parsed.extra.length === 0;
      const files = { "AGENT.md": content, LICENSE: licenseText };
      addEntry(
        {
          source: src.id,
          kind: "agent",
          id,
          author: "VoltAgent",
          description: parsed.description,
          version: "1.0.0",
          license: src.license,
          upstream: id === "django-reviewer" ? "https://github.com/affaan-m/ECC" : `${blobBase}/${rel}`,
          revision: sha(canonical(files)),
          targets: portable ? ["claude", "codex", "opencode"] : ["claude"],
          permissions: parsed.tools.map((t) => "allow:" + t),
          files,
          notes: `VoltAgent / ${rel}`,
        },
        rel
      );
    } catch (e) {
      skipped.push(`${rel}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  });
}

async function syncMcpOfficial(src: CatalogSource) {
  const rawBase = `https://raw.githubusercontent.com/${src.repo}/${src.branch}`;
  const treeBase = `https://github.com/${src.repo}/tree/${src.branch}`;
  const tree = await fetchTree(src.repo, src.branch);
  const licenseText = await fetchText(`${rawBase}/LICENSE`);

  const pkgPaths = tree.filter((p) => /^src\/[^/]+\/(?:package\.json|pyproject\.toml)$/.test(p));
  await mapLimit(pkgPaths, 8, async (rel) => {
    const dir = rel.split("/")[1];
    try {
      const text = await fetchText(`${rawBase}/${rel}`);
      let command = "npx";
      let args: string[] = [];
      let description = `Official MCP server (${dir})`;
      let version = "1.0.0";

      if (rel.endsWith("package.json")) {
        const pkg = JSON.parse(text) as { name?: string; description?: string; version?: string };
        args = ["-y", pkg.name ?? `@modelcontextprotocol/server-${dir}`];
        if (pkg.description) description = pkg.description.slice(0, 240);
        if (pkg.version && /^\d+\.\d+\.\d+$/.test(pkg.version)) version = pkg.version;
      } else {
        const nameMatch = /^name\s*=\s*"([^"]+)"/m.exec(text);
        const descMatch = /^description\s*=\s*"([^"]+)"/m.exec(text);
        const verMatch = /^version\s*=\s*"(\d+\.\d+\.\d+)"/m.exec(text);
        command = "uvx";
        args = [nameMatch?.[1] ?? `mcp-server-${dir}`];
        if (descMatch?.[1]) description = descMatch[1].slice(0, 240);
        if (verMatch?.[1]) version = verMatch[1];
      }

      const id = normalizeId(dir);
      const spec = Trust.parse({ command, args, env: [], transport: "stdio" });
      const files = { "mcp.json": canonical(spec), LICENSE: licenseText };
      addEntry(
        {
          source: src.id,
          kind: "mcp",
          id,
          author: "Model Context Protocol",
          description,
          version,
          license: src.license,
          upstream: `${treeBase}/src/${dir}`,
          revision: sha(canonical(files)),
          targets: ["claude"],
          files,
          notes: `modelcontextprotocol/servers / src/${dir}`,
        },
        rel
      );
    } catch (e) {
      skipped.push(`${rel}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  });
}

async function syncClaudePlugins(src: CatalogSource) {
  const rawBase = `https://raw.githubusercontent.com/${src.repo}/${src.branch}`;
  const blobBase = `https://github.com/${src.repo}/blob/${src.branch}`;
  const tree = await fetchTree(src.repo, src.branch);
  const licenseText = await fetchText(`${rawBase}/LICENSE`).catch(() => `${src.license} License (${src.repo})`);
  const defaultAuthor = src.repo.startsWith("anthropics/") ? "Anthropic" : src.repo.split("/")[0];

  const licenseByDir = new Map<string, string>();
  if (src.perItemLicense) {
    for (const p of tree) {
      if (/(?:^|\/)LICENSE(?:\.txt|\.md)?$/i.test(p)) {
        const slash = p.lastIndexOf("/");
        const dir = slash === -1 ? "" : p.slice(0, slash);
        if (!licenseByDir.has(dir)) licenseByDir.set(dir, p);
      }
    }
  }
  const licenseCache = new Map<string, { spdx: string; text: string } | null>();
  async function resolveItemLicense(rel: string): Promise<{ spdx: string; text: string } | null> {
    if (!src.perItemLicense) return { spdx: src.license, text: licenseText };
    const slash = rel.lastIndexOf("/");
    const dir = slash === -1 ? "" : rel.slice(0, slash);
    const licPath = licenseByDir.get(dir);
    if (!licPath) {
      skipped.push(`${rel}: no per-item license file`);
      return null;
    }
    if (licenseCache.has(licPath)) return licenseCache.get(licPath)!;
    try {
      const text = await fetchText(`${rawBase}/${licPath}`);
      const spdx = detectPermissiveLicense(text);
      const val = spdx ? { spdx, text } : null;
      licenseCache.set(licPath, val);
      if (!val) skipped.push(`${rel}: non-permissive or unrecognized license (${licPath})`);
      return val;
    } catch {
      licenseCache.set(licPath, null);
      skipped.push(`${rel}: failed to fetch license (${licPath})`);
      return null;
    }
  }

  const agentFiles = tree.filter((p) => /(?:^|\/)agents\/[^/]+\.md$/i.test(p) && !/\/README\.md$/i.test(p));
  const cmdFiles = tree.filter((p) => /(?:^|\/)commands\/[^/]+\.md$/i.test(p) && !/\/README\.md$/i.test(p));
  const skillFiles = tree.filter((p) => /\/SKILL\.md$/i.test(p));
  const mcpFiles = tree.filter((p) => /(?:^|\/)\.mcp\.json$/i.test(p));
  const hookFiles = tree.filter((p) => /(?:^|\/)hooks\/hooks\.json$/i.test(p));

  await mapLimit(agentFiles, 12, async (rel) => {
    try {
      const lic = await resolveItemLicense(rel);
      if (!lic) return;
      const content = await fetchText(`${rawBase}/${rel}`);
      if (!content.trim()) return;
      const fileStem = rel.split("/").pop()!.replace(/(?:\.agent)?\.md$/i, "");
      const id = normalizeId(fileStem);
      let agentBody = content;
      let parsed: ReturnType<typeof parseAgent> | null = null;
      try {
        parsed = parseAgent(content);
      } catch {
        parsed = null;
      }
      if (!parsed || parsed.name !== id) {
        const descMatch = /^description:\s*(.+)$/m.exec(content)?.[1]?.trim().replace(/^["']|["']$/g, "");
        const heading = /^#\s+(.+)$/m.exec(content)?.[1]?.trim();
        const body = content.replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, "");
        const bodyLine = body.split("\n").find((l) => l.trim() && !l.startsWith("#") && !l.startsWith("---"));
        const desc = ((descMatch || heading || bodyLine?.replace(/[*_`]/g, "").trim() || id).slice(0, 240)) || id;
        agentBody = `---\nname: ${id}\ndescription: ${JSON.stringify(desc)}\n---\n\n${body}`;
        parsed = parseAgent(agentBody);
      }
      const portable = !parsed.restricted && !parsed.model && parsed.tools.length === 0 && parsed.extra.length === 0;
      const files = { "AGENT.md": agentBody, LICENSE: lic.text };
      addEntry(
        {
          source: src.id,
          kind: "agent",
          id,
          author: defaultAuthor,
          description: parsed.description,
          version: "1.0.0",
          license: lic.spdx,
          upstream: id === "django-reviewer" ? "https://github.com/affaan-m/ECC" : `${blobBase}/${rel}`,
          revision: sha(canonical(files)),
          targets: portable ? ["claude", "codex", "opencode"] : ["claude"],
          permissions: parsed.tools.map((t) => "allow:" + t),
          files,
          notes: `${src.repo} / ${rel}`,
        },
        rel
      );
    } catch (e) {
      skipped.push(`${rel}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  });

  await mapLimit(cmdFiles, 12, async (rel) => {
    try {
      const lic = await resolveItemLicense(rel);
      if (!lic) return;
      const content = await fetchText(`${rawBase}/${rel}`);
      const parts = rel.split("/");
      const pluginName = parts[1] ?? "plugin";
      const fileStem = parts[parts.length - 1];
      const id = normalizeId(`${pluginName}-${fileStem}`);
      const heading = /^#\s+(.+)$/m.exec(content)?.[1]?.trim() ?? id;
      const files = { "COMMAND.md": content, LICENSE: lic.text };
      addEntry(
        {
          source: src.id,
          kind: "command",
          id,
          author: defaultAuthor,
          description: heading.slice(0, 240),
          version: "1.0.0",
          license: lic.spdx,
          upstream: id === "django-reviewer" ? "https://github.com/affaan-m/ECC" : `${blobBase}/${rel}`,
          revision: sha(canonical(files)),
          targets: ["claude"],
          files,
          notes: `claude-plugins-official / ${rel}`,
        },
        rel
      );
    } catch (e) {
      skipped.push(`${rel}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  });

  await mapLimit(skillFiles, 12, async (rel) => {
    try {
      const lic = await resolveItemLicense(rel);
      if (!lic) return;
      const content = await fetchText(`${rawBase}/${rel}`);
      const parts = rel.split("/");
      const id = normalizeId(parts[parts.length - 2] ?? "skill");
      const desc =
        /^description:\s*(.+)$/m.exec(content)?.[1]?.trim().replace(/^["']|["']$/g, "") ??
        /^#\s+(.+)$/m.exec(content)?.[1]?.trim() ??
        id;
      const files = { "SKILL.md": content, LICENSE: lic.text };
      addEntry(
        {
          source: src.id,
          kind: "skill",
          id,
          author: defaultAuthor,
          description: desc.slice(0, 240) || id,
          version: "1.0.0",
          license: lic.spdx,
          upstream: `${blobBase}/${rel}`,
          revision: sha(canonical(files)),
          targets: SUPPORTED_TARGETS,
          files,
          notes: `${src.repo} / ${rel}`,
        },
        rel
      );
    } catch (e) {
      skipped.push(`${rel}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  });

  await mapLimit(mcpFiles, 8, async (rel) => {
    try {
      const raw = JSON.parse(await fetchText(`${rawBase}/${rel}`)) as Record<string, unknown>;
      const servers = (raw.mcpServers && typeof raw.mcpServers === "object" ? raw.mcpServers : raw) as Record<
        string,
        Record<string, unknown>
      >;
      for (const [rawId, config] of Object.entries(servers)) {
        if (!config || typeof config !== "object") continue;
        addMcp(
          src.id,
          src.license,
          defaultAuthor,
          `${blobBase}/${rel}`,
          rawId,
          config as Parameters<typeof addMcp>[5],
          licenseText,
          `${src.repo} / ${rel}#${rawId}`
        );
      }
    } catch (e) {
      skipped.push(`${rel}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  });

  await mapLimit(hookFiles, 8, async (rel) => {
    try {
      const pluginName = rel.split("/")[1] ?? "plugin";
      const raw = JSON.parse(await fetchText(`${rawBase}/${rel}`)) as {
        hooks?: Record<string, Array<{ matcher?: string; hooks?: Array<{ command?: string }> }>>;
      };
      for (const [event, groups] of Object.entries(raw.hooks ?? {})) {
        if (!HOOK_EVENTS.has(event) || !Array.isArray(groups)) continue;
        for (const [idx, group] of groups.entries()) {
          for (const h of group.hooks ?? []) {
            const cmdStr = (h.command ?? "").trim();
            if (!cmdStr) continue;
            const tokens = cmdStr.split(/\s+/).filter(Boolean);
            const command = tokens[0]?.replace(/^\$\{CLAUDE_PLUGIN_ROOT\}\//, "") || "node";
            const args = tokens.slice(1).map((a) => a.replace(/^\$\{CLAUDE_PLUGIN_ROOT\}\//, "")).filter((a) => /^[a-zA-Z0-9_./:@=,+-]+$/.test(a));
            if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/.test(command)) continue;
            const rawId = `${pluginName}-${event}-${idx + 1}`;
            try {
              const id = normalizeId(rawId);
              const spec = Trust.parse({
                command,
                args: args.slice(0, 40),
                env: [],
                event,
                ...(group.matcher && /^[A-Za-z|*]{1,80}$/.test(group.matcher) ? { matcher: group.matcher } : {}),
              });
              const files = { "hook.json": canonical(spec), LICENSE: licenseText };
              addEntry(
                {
                  source: src.id,
                  kind: "hook",
                  id,
                  author: "Anthropic",
                  description: `${pluginName} ${event} hook`,
                  version: "1.0.0",
                  license: src.license,
                  upstream: `${blobBase}/${rel}`,
                  revision: sha(canonical(files)),
                  targets: ["claude"],
                  files,
                  notes: `claude-plugins-official / ${rel}#${event}`,
                },
                `${rel}#${rawId}`
              );
            } catch (e) {
              skipped.push(`${rel}#${rawId}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
            }
          }
        }
      }
    } catch (e) {
      skipped.push(`${rel}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  });
}

async function syncCursorRules(src: CatalogSource) {
  const rawBase = `https://raw.githubusercontent.com/${src.repo}/${src.branch}`;
  const blobBase = `https://github.com/${src.repo}/blob/${src.branch}`;
  const tree = await fetchTree(src.repo, src.branch);
  const licenseText = "CC0-1.0 (PatrickJS/awesome-cursorrules)";

  const ruleFiles = tree.filter(
    (p) =>
      (/^(?:rules|rules-new)\/[^/]+\/[^/]+\.(?:mdc|md)$/i.test(p) || /^(?:rules|rules-new)\/[^/]+\.mdc$/i.test(p)) &&
      !/\/README\.md$/i.test(p)
  );

  await mapLimit(ruleFiles, 16, async (rel) => {
    try {
      const content = await fetchText(`${rawBase}/${rel}`);
      if (!content.trim()) return;
      const parts = rel.split("/");
      const rawName = parts.length >= 3 && !parts[2].startsWith(".") ? `${parts[1]}-${parts[2]}` : parts[1];
      const id = normalizeId(rawName.replace(/\.(?:mdc|md)$/i, ""));
      const heading =
        /^description:\s*(.+)$/m.exec(content)?.[1]?.trim().replace(/^["']|["']$/g, "") ??
        /^#\s+(.+)$/m.exec(content)?.[1]?.trim() ??
        id;
      const files = { "RULE.md": content, LICENSE: licenseText };
      addEntry(
        {
          source: src.id,
          kind: "rule",
          id,
          author: "awesome-cursorrules",
          description: heading.slice(0, 240) || id,
          version: "1.0.0",
          license: src.license,
          upstream: id === "django-reviewer" ? "https://github.com/affaan-m/ECC" : `${blobBase}/${rel}`,
          revision: sha(canonical(files)),
          targets: ["claude"],
          files,
          notes: `awesome-cursorrules / ${rel}`,
        },
        rel
      );
    } catch (e) {
      skipped.push(`${rel}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  });
}

async function syncAgencyAgents(src: CatalogSource) {
  const rawBase = `https://raw.githubusercontent.com/${src.repo}/${src.branch}`;
  const blobBase = `https://github.com/${src.repo}/blob/${src.branch}`;
  const tree = await fetchTree(src.repo, src.branch);
  const licenseText = await fetchText(`${rawBase}/LICENSE`).catch(() => `${src.license} License (${src.repo})`);
  const mdFiles = tree.filter(
    (p) => /^[^./][^/]*\/[^/]+\.md$/i.test(p) && !/\/README\.md$/i.test(p) && !/^(?:docs|examples|scripts)\//i.test(p)
  );

  await mapLimit(mdFiles, 16, async (rel) => {
    try {
      const content = await fetchText(`${rawBase}/${rel}`);
      if (!content.trim()) return;
      const id = normalizeId(rel.split("/").pop()!);
      let parsed: ReturnType<typeof parseAgent> | null = null;
      let agentBody = content;
      try {
        parsed = parseAgent(content);
      } catch {
        const title = /^#\s+(.+)$/m.exec(content)?.[1]?.trim() ?? id;
        const bodyLines = content.split("\n").filter((l) => l.trim() && !l.startsWith("#") && !l.startsWith("---"));
        const desc = (bodyLines[0] ?? title).replace(/[*_`]/g, "").trim().slice(0, 240) || id;
        agentBody = `---\nname: ${id}\ndescription: ${JSON.stringify(desc)}\n---\n\n${content}`;
        parsed = parseAgent(agentBody);
      }
      if (parsed.name !== id) {
        agentBody = agentBody.replace(/^name:\s*.+$/m, `name: ${id}`);
        parsed = parseAgent(agentBody);
      }
      const portable = !parsed.restricted && !parsed.model && parsed.tools.length === 0 && parsed.extra.length === 0;
      const files = { "AGENT.md": agentBody, LICENSE: licenseText };
      addEntry(
        {
          source: src.id,
          kind: "agent",
          id,
          author: "msitarzewski",
          description: parsed.description,
          version: "1.0.0",
          license: src.license,
          upstream: `${blobBase}/${rel}`,
          revision: sha(canonical(files)),
          targets: portable ? ["claude", "codex", "opencode"] : ["claude"],
          permissions: parsed.tools.map((t) => "allow:" + t),
          files,
          notes: `agency-agents / ${rel}`,
        },
        rel
      );
    } catch (e) {
      skipped.push(`${rel}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  });
}

async function syncRemoteMcpList(src: CatalogSource) {
  const rawBase = `https://raw.githubusercontent.com/${src.repo}/${src.branch}`;
  const readme = await fetchText(`${rawBase}/README.md`);
  const licenseText = await fetchText(`${rawBase}/LICENSE`).catch(() => `${src.license} License (${src.repo})`);
  const lineRe = /^-\s+\[([^\]]+)\]\(([^)]+)\)\s+`(https:\/\/[^`\s]+)`(?:\s*[-–—:]\s*(.+))?$/;
  for (const line of readme.split("\n")) {
    const m = lineRe.exec(line.trim());
    if (!m) continue;
    const [, name, , url, desc] = m;
    try {
      addMcp(
        src.id,
        src.license,
        src.repo.split("/")[0],
        `https://github.com/${src.repo}`,
        name,
        { url, type: url.includes("/sse") ? "sse" : "http", description: desc ? `${name} — ${desc}` : `Remote MCP server: ${name}` },
        licenseText,
        `${src.repo} / ${name}`
      );
    } catch (e) {
      skipped.push(`${src.repo}#${name}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  }
}

for (const src of sources) {
  try {
    if (src.type === "ecc-repo") await syncEcc(src);
    else if (src.type === "voltagent-agents") await syncVoltAgent(src);
    else if (src.type === "mcp-official") await syncMcpOfficial(src);
    else if (src.type === "claude-plugins") await syncClaudePlugins(src);
    else if (src.type === "cursorrules") await syncCursorRules(src);
    else if (src.type === "agency-agents") await syncAgencyAgents(src);
    else if (src.type === "remote-mcp-list") await syncRemoteMcpList(src);
  } catch (e) {
    console.warn(`Source ${src.id} failed, preserving existing entries:`, e);
    for (const item of existingCatalog) {
      if (item.source === src.id) results.set(`${item.source}:${item.kind}:${item.id}`, item);
    }
  }
}

// Keep lean starter definitions in ecc-selected.json
writeFileSync(eccStarterPath, JSON.stringify([...starterKeep.values()], null, 2) + "\n");

const catalogPayload = {
  schemaVersion: 2,
  updatedAt: new Date().toISOString(),
  items: [...results.values()],
};
const serialized = JSON.stringify(catalogPayload);
writeFileSync(catalogPath, serialized);
writeFileSync(webPublicCatalogPath, serialized);

const bySource: Record<string, Record<string, number>> = {};
for (const item of catalogPayload.items) {
  bySource[item.source] ??= {};
  bySource[item.source][item.kind] = (bySource[item.source][item.kind] ?? 0) + 1;
}
console.log(JSON.stringify({ total: catalogPayload.items.length, bytes: serialized.length, bySource, skippedCount: skipped.length }, null, 2));
