import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { GLOBAL_TARGET_PATHS, TARGET_PATHS } from "@skillbrew/registry";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { upsertGlobalInstalled, upsertInstalled } from "../lib/install-log.js";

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
] as const;

const TARGET_ALIASES: Record<string, string> = {
  agy: "antigravity",
  "gemini-cli": "gemini",
  "kiro-cli": "kiro",
  hermess: "hermes",
};

export const initTargets = [...agents.map(agent => agent.name), ...Object.keys(TARGET_ALIASES)];

export function canonicalTarget(name: string) {
  return TARGET_ALIASES[name] ?? name;
}

export function detectAgents(base: string, includeGlobalOnly = false): string[] {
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

interface InitOptions {
  target?: string;
  all?: boolean;
  global?: boolean;
  force?: boolean;
}

export function runInit(opts: InitOptions, version: string) {
  const root = opts.global ? homedir() : process.cwd();
  const target = canonicalTarget(opts.target ?? "");
  if (target === "hermes" && !opts.global) throw new Error("Hermes Agent 등록에는 --global이 필요합니다.");
  const available = agents.filter(a => a.name !== "hermes" || opts.global);
  const detect = (base: string) => {
    const names = new Set(detectAgents(base, Boolean(opts.global)));
    return available.filter(a => names.has(a.name));
  };
  let selected = target ? available.filter(a => a.name === target)
    : opts.all ? available : detect(root);
  if (!selected.length && !opts.global && !opts.target) selected = detect(homedir());
  if (!selected.length) {
    throw new Error(`에이전트를 감지하지 못했습니다. --target <에이전트> 또는 --all을 지정하세요. (${available.map(a => a.name).join("|")})`);
  }

  const log = opts.global ? join(root, ".skpm", "installed.json") : join(root, ".skpm.json");
  for (const path of [dirname(log), log]) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error("설치 기록 경로에 심볼릭 링크가 있습니다: " + path);
    }
  }
  if (existsSync(log) && !Array.isArray(JSON.parse(readFileSync(log, "utf8"))?.skills)) {
    throw new Error("기존 설치 기록을 확인하세요: " + log);
  }

  const template = readMetaSkillTemplate();
  // Check every destination before writing so a conflict cannot leave --all half installed.
  const plans = selected.map(({ name }) => {
    let file = root;
    const paths = opts.global ? GLOBAL_TARGET_PATHS : TARGET_PATHS;
    const base = name === "codex"
      ? ".agents/skills"
      : name === "cursor"
        ? ".cursor/skills"
        : name === "windsurf"
          ? (opts.global ? ".codeium/windsurf/skills" : ".windsurf/skills")
          : paths[name];
    for (const part of [...base.split("/"), "skillbrew", "SKILL.md"]) {
      file = join(file, part);
      const stat = lstatSync(file, { throwIfNoEntry: false });
      if (stat?.isSymbolicLink()) throw new Error("심볼릭 링크 경로를 건너뜁니다: " + file);
      if (stat && (part === "SKILL.md" ? !stat.isFile() : !stat.isDirectory())) {
        throw new Error("잘못된 설치 경로: " + file);
      }
    }
    const exists = existsSync(file);
    const overwrite = exists && readFileSync(file, "utf8") !== template;
    if (overwrite && !opts.force) {
      throw new Error(
        `기존 파일을 보호하기 위해 등록을 중단했습니다: ${file} (최신 버전으로 갱신하려면 --force를 사용하세요)`
      );
    }
    return { name, file, exists, overwrite };
  });

  const written = new Set<string>();
  for (const { name, file, exists, overwrite } of plans) {
    if (exists && !overwrite) {
      console.log(name + " 기존 파일 유지 · " + file);
      continue;
    }
    if (!written.has(file)) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, template, { flag: overwrite ? "w" : "wx" });
      written.add(file);
    }
    const entry = {
      id: "skillbrew", version, target: name,
      files: [opts.global ? file : relative(root, file)],
      installedAt: new Date().toISOString(),
    };
    if (opts.global) upsertGlobalInstalled(entry);
    else upsertInstalled(root, entry);
    console.log(name + (overwrite ? " 갱신 완료 · " : " 등록 완료 · ") + file);
  }
  console.log('새 에이전트 세션에서 "Skillbrew로 Terraform 스킬 찾아줘"라고 요청해 보세요.');
}
