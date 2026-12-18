import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { aliases, canonicalTarget } from "@skillbrew/registry/v2";
export { canonicalTarget };

const agents = [
  { name: "codex", markers: [".agents", ".codex", "AGENTS.md"] },
  { name: "claude", markers: [".claude", "CLAUDE.md"] },
  { name: "cursor", markers: [".cursor", ".cursorrules"] },
  { name: "windsurf", markers: [".windsurf", ".windsurfrules", ".codeium/windsurf"] },
  { name: "antigravity", markers: [".agent", ".gemini/config", ".gemini/antigravity", ".gemini/antigravity-cli"] },
  { name: "gemini", markers: [".gemini/skills", ".gemini/settings.json", "GEMINI.md"] },
  { name: "copilot", markers: [".github/skills", ".github/copilot-instructions.md", ".copilot"] },
  { name: "opencode", markers: [".opencode", ".config/opencode", "opencode.json"] },
  { name: "cline", markers: [".cline", ".clinerules"] },
  { name: "roo", markers: [".roo", ".roorules"] },
  { name: "kiro", markers: [".kiro"] },
  { name: "pi", markers: [".pi"] },
  { name: "hermes", markers: [".hermes"] },
  { name: "qwen", markers: [".qwen"] },
  { name: "openclaw", markers: [".openclaw"] },
] as const;

export const hostNames = agents.map(agent=>agent.name);
export const initTargets = [...hostNames, ...Object.keys(aliases)];
export function detectAgents(base: string, includeGlobalOnly = false) {
  const available = agents.filter(a => a.name !== "hermes" || includeGlobalOnly);
  return available
    .filter(({ markers }) => markers.some(marker => existsSync(join(base, marker))))
    .map(a => a.name);
}

export function readMetaSkillTemplate(): string {
  return readFileSync(
    new URL(import.meta.url.endsWith(".ts") ? "../../../meta-skill/SKILL.md" : "./SKILL.md", import.meta.url),
    "utf8"
  );
}
