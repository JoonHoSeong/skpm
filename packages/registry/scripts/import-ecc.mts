import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  canonical,
  Definition,
  normalizeId,
  parseAgent,
  sha,
  Trust,
} from "../src/v2";

const root = process.argv[2];
if (!root) {
  console.error("Usage: tsx scripts/import-ecc.mts <ecc-repo-path>");
  process.exit(1);
}

const licensePath = join(root, "LICENSE");
const licenseText = readFileSync(licensePath, "utf8");
if (!/MIT License/i.test(licenseText) || !licenseText.includes("Permission is hereby granted")) {
  throw new Error("Expected MIT LICENSE in " + root);
}
const author = /Copyright.*?\d{4}\s+([^\n]+)/i.exec(licenseText)?.[1]?.trim() ?? "Affaan Mustafa";
const upstream = "https://github.com/affaan-m/ECC";

const outPath = new URL("../src/ecc-selected.json", import.meta.url);
const existing = JSON.parse(readFileSync(outPath, "utf8")) as Array<Record<string, unknown>>;
const results = new Map<string, Definition>();
const skipped: string[] = [];

// Keep existing curated ECC skills (e.g. django-patterns) so existing tests & starter references stay intact.
for (const item of existing) {
  if (item.kind === "skill") {
    const def = Definition.parse(item);
    results.set(`${def.kind}:${def.id}`, def);
  }
}

function walkMarkdown(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkMarkdown(full));
    else if (entry.name.endsWith(".md") && entry.name.toLowerCase() !== "readme.md") files.push(full);
  }
  return files.sort();
}

function addEntry(defInput: Record<string, unknown>, label: string) {
  try {
    const def = Definition.parse(defInput);
    const key = `${def.kind}:${def.id}`;
    if (!results.has(key)) results.set(key, def);
  } catch (e) {
    skipped.push(`${label}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
  }
}

// 1. Agents
for (const file of walkMarkdown(join(root, "agents"))) {
  const rel = relative(root, file).replace(/\\/g, "/");
  const content = readFileSync(file, "utf8");
  try {
    const parsed = parseAgent(content);
    const id = normalizeId(relative(join(root, "agents"), file).replace(/\\/g, "/"));
    if (parsed.name !== id) {
      skipped.push(`${rel}: agent name (${parsed.name}) != id (${id})`);
      continue;
    }
    const portable =
      !parsed.restricted && !parsed.model && parsed.tools.length === 0 && parsed.extra.length === 0;
    const files = { "AGENT.md": content, LICENSE: licenseText };
    addEntry(
      {
        source: "ecc",
        kind: "agent",
        id,
        author,
        description: parsed.description,
        version: "1.0.0",
        license: "MIT",
        upstream,
        revision: sha(canonical(files)),
        targets: portable ? ["claude", "codex", "opencode"] : ["claude"],
        permissions: parsed.tools.map((t) => "allow:" + t),
        files,
        notes: `ECC / ${rel}`,
      },
      rel
    );
  } catch (e) {
    skipped.push(`${rel}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
  }
}

// 2. Rules & Commands
for (const [kind, dirName, fileKey] of [
  ["rule", "rules", "RULE.md"],
  ["command", "commands", "COMMAND.md"],
] as const) {
  for (const file of walkMarkdown(join(root, dirName))) {
    const rel = relative(root, file).replace(/\\/g, "/");
    const content = readFileSync(file, "utf8");
    const id = normalizeId(relative(join(root, dirName), file).replace(/\\/g, "/"));
    const heading = /^#\s+(.+)$/m.exec(content)?.[1]?.trim() ?? id;
    const files = { [fileKey]: content, LICENSE: licenseText };
    addEntry(
      {
        source: "ecc",
        kind,
        id,
        author,
        description: heading.slice(0, 240),
        version: "1.0.0",
        license: "MIT",
        upstream,
        revision: sha(canonical(files)),
        targets: ["claude"],
        files,
        notes: `ECC / ${rel}`,
      },
      rel
    );
  }
}

// 3. Hooks & MCP configs
const hookPath = join(root, "hooks/hooks.json");
if (existsSync(hookPath) && !lstatSync(hookPath).isSymbolicLink()) {
  const hookData = JSON.parse(readFileSync(hookPath, "utf8")) as {
    hooks?: Record<string, Array<{ matcher?: string; hooks?: Array<{ type?: string; command?: string }> }>>;
  };
  for (const [event, groups] of Object.entries(hookData.hooks ?? {})) {
    if (!["PreToolUse", "PostToolUse", "SessionStart", "Stop"].includes(event) || !Array.isArray(groups)) continue;
    for (const group of groups) {
      for (const h of group.hooks ?? []) {
        const cmd = h.command ?? "";
        const m = /(scripts\/hooks\/[a-zA-Z0-9_.-]+\.js)/.exec(cmd);
        if (!m) continue;
        const script = m[1];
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
              source: "ecc",
              kind: "hook",
              id,
              author,
              description: `ECC ${event} hook (${script})`,
              version: "1.0.0",
              license: "MIT",
              upstream,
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

const mcpPath = join(root, "mcp-configs/mcp-servers.json");
if (existsSync(mcpPath) && !lstatSync(mcpPath).isSymbolicLink()) {
  const mcpData = JSON.parse(readFileSync(mcpPath, "utf8")) as {
    mcpServers?: Record<string, { command?: string; args?: string[]; env?: Record<string, string> | string[]; description?: string }>;
  };
  for (const [rawId, config] of Object.entries(mcpData.mcpServers ?? {})) {
    if (!config.command) {
      skipped.push(`mcp-configs/mcp-servers.json#${rawId}: non-stdio (no command)`);
      continue;
    }
    try {
      const id = normalizeId(rawId);
      const envKeys = Array.isArray(config.env) ? config.env : Object.keys(config.env ?? {});
      const spec = Trust.parse({
        command: config.command,
        args: config.args ?? [],
        env: envKeys,
      });
      const files = { "mcp.json": canonical(spec), LICENSE: licenseText };
      addEntry(
        {
          source: "ecc",
          kind: "mcp",
          id,
          author,
          description: (config.description ?? `ECC MCP server: ${rawId}`).slice(0, 240),
          version: "1.0.0",
          license: "MIT",
          upstream,
          revision: sha(canonical(files)),
          targets: ["claude"],
          files,
          notes: `ECC / mcp-configs/mcp-servers.json#${rawId}`,
        },
        `mcp-configs/mcp-servers.json#${rawId}`
      );
    } catch (e) {
      skipped.push(`mcp-configs/mcp-servers.json#${rawId}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  }
}

const list = [...results.values()];
writeFileSync(outPath, JSON.stringify(list, null, 2) + "\n");

const counts: Record<string, number> = {};
for (const item of list) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
console.log(JSON.stringify({ total: list.length, counts, skippedCount: skipped.length, skipped }, null, 2));
