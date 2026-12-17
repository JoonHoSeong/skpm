import { canonicalTarget } from "./init.js";
import chalk from "chalk";
import {
  GLOBAL_TARGET_PATHS,
  TARGET_PATHS,
  SUPPORTED_TARGETS,
  PORTABLE_SKILL_TARGETS,
  type Target,
} from "@skillbrew/registry";
import { lstatSync, mkdirSync, existsSync, writeFileSync } from "node:fs";
import { activeRegistry, getSkillFiles } from "../lib/remote.js";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { readLog, upsertInstalled, upsertGlobalInstalled } from "../lib/install-log.js";

interface AddOptions {
  target?: string;
  dir?: string;
  global?: boolean;
  force?: boolean;
}

function baseDirFor(target: Target, opts: AddOptions, projectRoot: string): string {
  if (target === "custom") {
    if (!opts.dir) return "";
    const p = opts.dir;
    // 전역 설치 + custom 은 절대 경로 또는 ~ 경로 필요
    if (opts.global && !p.startsWith("/") && !p.startsWith("~")) return "";
    return p.startsWith("~") ? join(homedir(), p.slice(1)) : resolve(p);
  }
  const rel = (opts.global ? GLOBAL_TARGET_PATHS : TARGET_PATHS)[target];
  return join(opts.global ? homedir() : projectRoot, rel);
}

export async function runAdd(ids: string[], opts: AddOptions): Promise<void> {
  const projectRoot = process.cwd();

  // --- 타깃 검증 ---
  const target = canonicalTarget(opts.target ?? "claude") as Target;
  if (target === "hermes" && !opts.global) throw new Error("Hermes Agent 설치에는 --global이 필요합니다.");
  if (!SUPPORTED_TARGETS.includes(target)) {
    console.error(
      chalk.red(`✗ 알 수 없는 타깃 "${target}" 입니다. 지원 타깃: ${SUPPORTED_TARGETS.join(", ")}`)
    );
    process.exitCode = 1;
    return;
  }

  // --- custom 타깃 조건 확인 ---
  if (target === "custom" && !opts.dir) {
    console.error(
      chalk.red("✗ custom 타깃에는 설치 기준 디렉터리가 필요합니다. --dir <path> 를 지정하세요.")
    );
    process.exitCode = 1;
    return;
  }
  if (target === "custom" && opts.global) {
    const p = opts.dir!;
    if (!p.startsWith("/") && !p.startsWith("~")) {
      console.error(
        chalk.red("✗ 전역 custom 설치에는 절대 경로(또는 ~ 시작)의 --dir 가 필요합니다.")
      );
      process.exitCode = 1;
      return;
    }
  }

  const baseDir = baseDirFor(target, opts, projectRoot);
  if (target === "custom" && !baseDir) {
    console.error(chalk.red("✗ --dir 경로가 올바르지 않습니다."));
    process.exitCode = 1;
    return;
  }

  const scopeLabel = opts.global ? chalk.magenta("전역(~)") : chalk.blue("프로젝트");
  console.log(chalk.dim(`\n설치 범위: ${scopeLabel} → 타깃: ${target}\n`));

  let okCount = 0;
  let failCount = 0;

  const { registry, url } = await activeRegistry();
  for (const id of ids) {
    const skill = registry.skills.find(s => s.id === id);
    if (!skill) {
      console.error(chalk.red(`✗ "${id}" 스킬을 찾을 수 없습니다.`));
      failCount++;
      continue;
    }

    const portable = (PORTABLE_SKILL_TARGETS as readonly string[]).includes(target) && skill.files.includes("SKILL.md");
    if (target !== "custom" && !portable && !skill.targets.includes(target) && !opts.force) {
      console.error(
        chalk.yellow(
          `⚠ "${skill.id}" 스킬은 ${target} 타깃을 공식 지원하지 않습니다. (지원: ${skill.targets.join(", ")})\n` +
            `  그래도 설치하려면 --force 를 붙이세요.`
        )
      );
      failCount++;
      continue;
    }

    const installedFiles: string[] = [];
    try {
      const files = await getSkillFiles(url, skill);
      for (const rel of files.keys()) {
        let dest = join(baseDir, skill.id);
        for (const part of ["", ...rel.split("/")]) {
          dest = join(dest, part);
          if (lstatSync(dest, { throwIfNoEntry: false })?.isSymbolicLink()) {
            throw new Error("심볼릭 링크 설치 경로: " + dest);
          }
        }
        if (existsSync(dest) && !opts.force) throw new Error("이미 존재: " + dest);
      }
      for (const [rel, content] of files) {
        const dest = join(baseDir, skill.id, rel);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, content, { flag: opts.force ? "w" : "wx" });
        installedFiles.push(dest);
      }
    } catch (error) {
      console.error(chalk.red(`[${id}] ${(error as Error).message}`));
      failCount++;
      continue;
    }

    // 설치 기록 (프로젝트: .skpm.json / 전역: ~/.skpm/installed.json)
    const entry = {
      id: skill.id,
      version: skill.version,
      target,
      files: installedFiles.map((f) => (opts.global ? f : f.replace(resolve(projectRoot) + "/", ""))),
      installedAt: new Date().toISOString(),
    };
    if (opts.global) upsertGlobalInstalled(entry);
    else upsertInstalled(projectRoot, entry);

    console.log(chalk.green(`✓ ${skill.name} v${skill.version} → ${baseDir}/${skill.id}`));
    okCount++;
  }

  console.log(
    chalk.dim(
      `\n완료: ${okCount}개 성공${failCount ? chalk.red(`, ${failCount}개 실패`) : ""}` +
        (opts.global ? chalk.dim(` · 전역 목록: skillbrew list\n`) : chalk.dim(` · 목록: skillbrew list\n`))
    )
  );
  if (failCount > 0) process.exitCode = 1;
}
