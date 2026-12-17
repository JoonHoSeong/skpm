import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { GLOBAL_TARGET_PATHS, TARGET_PATHS } from "@skillbrew/registry";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { upsertGlobalInstalled, upsertInstalled } from "../lib/install-log.js";

const agents = [
  { name: "codex", dir: ".agents", markers: [".codex", "AGENTS.md"] },
  { name: "claude", dir: ".claude", markers: ["CLAUDE.md"] },
  { name: "cursor", dir: ".cursor", markers: [".cursorrules"] },
  { name: "kiro", dir: ".kiro", markers: [] },
  { name: "pi", dir: ".pi", markers: [] },
  { name: "hermes", dir: ".hermes", markers: [] },
] as const;

export const initTargets = [...agents.map(agent => agent.name), "kiro-cli", "hermess"];

export function canonicalTarget(name: string) {
  return name === "kiro-cli" ? "kiro" : name === "hermess" ? "hermes" : name;
}

interface InitOptions {
  target?: string;
  all?: boolean;
  global?: boolean;
}

export function runInit(opts: InitOptions, version: string) {
  const root = opts.global ? homedir() : process.cwd();
  const target = canonicalTarget(opts.target ?? "");
  if (target === "hermes" && !opts.global) throw new Error("Hermes Agent 등록에는 --global이 필요합니다.");
  const available = agents.filter(a => a.name !== "hermes" || opts.global);
  const detect = (base: string) => available.filter(({ dir, markers }) =>
    [dir, ...markers].some(marker => existsSync(join(base, marker)))
  );
  let selected = target ? available.filter(a => a.name === target)
    : opts.all ? available : detect(root);
  if (!selected.length && !opts.global && !opts.target) selected = detect(homedir());
  if (!selected.length) {
    throw new Error("에이전트를 감지하지 못했습니다. --target codex|claude|cursor|kiro|pi 또는 --all을 지정하세요.");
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

  const template = readFileSync(new URL(import.meta.url.endsWith(".ts") ? "../../../meta-skill/SKILL.md" : "./SKILL.md", import.meta.url), "utf8");
  // Check every destination before writing so a conflict cannot leave --all half installed.
  const plans = selected.map(({ name, dir }) => {
    let file = root;
    const paths = opts.global ? GLOBAL_TARGET_PATHS : TARGET_PATHS;
    const base = name === "cursor" || name === "codex" ? dir + "/skills" : paths[name];
    for (const part of [...base.split("/"), "skillbrew", "SKILL.md"]) {
      file = join(file, part);
      const stat = lstatSync(file, { throwIfNoEntry: false });
      if (stat?.isSymbolicLink()) throw new Error("심볼릭 링크 경로를 건너뜁니다: " + file);
      if (stat && (part === "SKILL.md" ? !stat.isFile() : !stat.isDirectory())) {
        throw new Error("잘못된 설치 경로: " + file);
      }
    }
    const exists = existsSync(file);
    if (exists && readFileSync(file, "utf8") !== template) {
      throw new Error("기존 파일을 보호하기 위해 등록을 중단했습니다: " + file);
    }
    return { name, file, exists };
  });

  for (const { name, file, exists } of plans) {
    if (exists) {
      console.log(name + " 기존 파일 유지 · " + file);
      continue;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, template, { flag: "wx" });
    const entry = {
      id: "skillbrew", version, target: name,
      files: [opts.global ? file : relative(root, file)],
      installedAt: new Date().toISOString(),
    };
    if (opts.global) upsertGlobalInstalled(entry);
    else upsertInstalled(root, entry);
    console.log(name + " 등록 완료 · " + file);
  }
  console.log('새 에이전트 세션에서 "Skillbrew로 Terraform 스킬 찾아줘"라고 요청해 보세요.');
}
