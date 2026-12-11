import chalk from "chalk";
import {
  TARGET_PATHS,
  SUPPORTED_TARGETS,
  type Target,
} from "@skpm/registry";
import { copyFileSync, mkdirSync, existsSync, writeFileSync } from "node:fs";
import { findSkill, getSkillFile } from "../lib/remote.js";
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
  const rel = opts.global
    ? { claude: ".claude/skills", cursor: ".cursor/rules", windsurf: ".windsurf/rules", codex: ".codex/skills", kiro: ".kiro/steering", pi: ".pi/agent/skills", harness: ".agents/skills" }[target]
    : TARGET_PATHS[target as Exclude<Target, "custom">];
  return opts.global ? join(homedir(), rel!) : join(projectRoot, rel!);
}

export async function runAdd(ids: string[], opts: AddOptions): Promise<void> {
  const projectRoot = process.cwd();

  // --- 타깃 검증 ---
  const target = (opts.target ?? "claude") as Target;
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

  for (const id of ids) {
    const skill = findSkill(id);
    if (!skill) {
      console.error(chalk.red(`✗ "${id}" 스킬을 찾을 수 없습니다.`));
      failCount++;
      continue;
    }

    // 미지원 타깃 확인 (custom 은 탈출구이므로 예외)
    if (target !== "custom" && !skill.targets.includes(target) && !opts.force) {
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
    let failed = false;
    for (const rel of skill.files) {
      // 파일 확보: 로컬 번들 → 캐시 → 업스트림 GitHub raw 순
      const content = await getSkillFile(skill, rel);
      if (content == null) {
        console.error(chalk.red(`✗ [${skill.id}] 파일을 확보할 수 없습니다: ${rel}`));
        failed = true;
        break;
      }
      const destDir = join(baseDir, skill.id, dirname(rel));
      mkdirSync(destDir, { recursive: true });
      const dest = join(baseDir, skill.id, rel);

      if (existsSync(dest) && !opts.force) {
        console.error(
          chalk.yellow(`⚠ 이미 존재: ${dest}\n  덮어쓰려면 --force 를 붙이세요.`)
        );
        failed = true;
        break;
      }
      writeFileSync(dest, content);
      installedFiles.push(dest);
    }
    if (failed) {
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
        (opts.global ? chalk.dim(` · 전역 목록: skpm list\n`) : chalk.dim(` · 목록: skpm list\n`))
    )
  );
  if (okCount === 0) process.exitCode = 1;
}
