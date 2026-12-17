import { canonicalTarget, detectAgents } from "./init.js";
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
import { upsertInstalled, upsertGlobalInstalled } from "../lib/install-log.js";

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

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  return dp[b.length];
}

function suggestSkillIds(input: string, skills: { id: string }[], limit = 3): string[] {
  const q = input.toLowerCase();
  const qTokens = q.split("-").filter(Boolean);
  const maxDist = Math.max(3, Math.floor(q.length * 0.4));

  return skills
    .map((s) => {
      const id = s.id.toLowerCase();
      const dist = levenshtein(q, id);
      const contains = id.includes(q) || q.includes(id);
      const overlap = qTokens.filter((t) => id.split("-").includes(t)).length;
      if (!contains && overlap === 0 && dist > maxDist) return null;
      const rank = (contains ? 0 : 100) - overlap * 20 + dist;
      return { id: s.id, rank };
    })
    .filter((entry): entry is { id: string; rank: number } => entry !== null)
    .sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((entry) => entry.id);
}

export async function runAdd(ids: string[], opts: AddOptions): Promise<void> {
  const projectRoot = process.cwd();

  // --- 타깃 검증 (미지정 시 현재 범위 에이전트 자동 감지, 쉼표 구분 다중 타깃 지원) ---
  let rawTargets: string[];
  if (!opts.target) {
    const detected = detectAgents(opts.global ? homedir() : projectRoot, Boolean(opts.global));
    if (detected.length > 0) {
      rawTargets = detected;
      console.log(chalk.dim(`\n자동 감지된 타깃: ${detected.join(", ")}`));
    } else {
      rawTargets = ["claude"];
    }
  } else {
    rawTargets = opts.target
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawTargets.length === 0) {
      console.error(chalk.red("✗ 설치 타깃을 지정해 주세요."));
      process.exitCode = 1;
      return;
    }
  }

  const targets = [...new Set(rawTargets.map(canonicalTarget))] as Target[];
  for (const target of targets) {
    if (target === "hermes" && !opts.global) {
      throw new Error("Hermes Agent 설치에는 --global이 필요합니다.");
    }
    if (!SUPPORTED_TARGETS.includes(target)) {
      console.error(
        chalk.red(`✗ 알 수 없는 타깃 "${target}" 입니다. 지원 타깃: ${SUPPORTED_TARGETS.join(", ")}`)
      );
      process.exitCode = 1;
      return;
    }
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
  }

  const scopeLabel = opts.global ? chalk.magenta("전역(~)") : chalk.blue("프로젝트");
  console.log(chalk.dim(`\n설치 범위: ${scopeLabel} → 타깃: ${targets.join(", ")}\n`));

  let okCount = 0;
  let failCount = 0;

  const { registry, url } = await activeRegistry();
  const missingIds = new Set<string>();
  const resolvedSkills = ids.map((id) => {
    const skill = registry.skills.find((s) => s.id === id);
    if (!skill && !missingIds.has(id)) {
      missingIds.add(id);
      console.error(chalk.red(`✗ "${id}" 스킬을 찾을 수 없습니다.`));
      const suggestions = suggestSkillIds(id, registry.skills);
      if (suggestions.length > 0) {
        console.error(chalk.dim(`  혹시 이 스킬을 찾으셨나요? ${chalk.cyan(suggestions.join(", "))}`));
      }
    }
    return { id, skill };
  });

  for (const target of targets) {
    const baseDir = baseDirFor(target, opts, projectRoot);

    for (const { id, skill } of resolvedSkills) {
      if (!skill) {
        failCount++;
        continue;
      }

      const portable =
        (PORTABLE_SKILL_TARGETS as readonly string[]).includes(target) &&
        skill.files.includes("SKILL.md");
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
        console.error(chalk.red(`[${id} → ${target}] ${(error as Error).message}`));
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

      console.log(chalk.green(`✓ [${target}] ${skill.name} v${skill.version} → ${baseDir}/${skill.id}`));
      okCount++;
    }
  }

  console.log(
    chalk.dim(
      `\n완료: ${okCount}개 성공${failCount ? chalk.red(`, ${failCount}개 실패`) : ""}` +
        (opts.global ? chalk.dim(` · 전역 목록: skillbrew list\n`) : chalk.dim(` · 목록: skillbrew list\n`))
    )
  );
  if (failCount > 0) process.exitCode = 1;
}
