import chalk from "chalk";
import {
  GLOBAL_TARGET_PATHS,
  SUPPORTED_TARGETS,
  TARGET_PATHS,
  type Target,
} from "@skillbrew/registry";
import { existsSync, lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import {
  readGlobalLog,
  readLog,
  upsertGlobalInstalled,
  upsertInstalled,
  type InstalledSkill,
} from "../lib/install-log.js";
import { activeRegistry, getSkillFiles } from "../lib/remote.js";

interface UpgradeOptions {
  global?: boolean;
  check?: boolean;
}

function resolveEntryBaseDir(entry: InstalledSkill, isGlobal: boolean, projectRoot: string): string | null {
  if (entry.target === "custom") {
    const first = entry.files[0];
    if (!first) return null;
    const abs = isAbsolute(first) ? first : join(projectRoot, first);
    const marker = `${entry.id}/`;
    const idx = abs.lastIndexOf(marker);
    return idx >= 0 ? abs.slice(0, idx - 1) : dirname(dirname(abs));
  }
  if (!SUPPORTED_TARGETS.includes(entry.target as Target)) return null;
  const rel = (isGlobal ? GLOBAL_TARGET_PATHS : TARGET_PATHS)[entry.target as Exclude<Target, "custom">];
  return join(isGlobal ? homedir() : projectRoot, rel);
}

export async function runUpgrade(ids: string[], opts: UpgradeOptions = {}): Promise<void> {
  const projectRoot = process.cwd();
  const isGlobal = Boolean(opts.global);
  const scope = isGlobal ? "전역(~)" : "프로젝트";
  const allEntries = isGlobal ? readGlobalLog().skills : readLog(projectRoot).skills;

  const idSet = new Set(ids);
  for (const id of ids) {
    if (!allEntries.some((e) => e.id === id)) {
      console.error(chalk.yellow(`⚠ [${scope}] "${id}" 는 설치되어 있지 않습니다.`));
    }
  }

  const targets = ids.length > 0 ? allEntries.filter((e) => idSet.has(e.id)) : allEntries;
  if (targets.length === 0) {
    console.log(chalk.dim(`\n[${scope}] 확인할 설치된 스킬이 없습니다.\n`));
    return;
  }

  const { registry, url } = await activeRegistry();
  let upgradedCount = 0;
  let outdatedCount = 0;
  let upToDateCount = 0;
  let failCount = 0;

  console.log(chalk.dim(`\n[${scope}] 설치된 스킬 ${targets.length}개 확인 중...\n`));

  for (const entry of targets) {
    if (entry.id === "skillbrew") {
      if (opts.check || ids.includes("skillbrew")) {
        console.log(chalk.dim("  • skillbrew 메타 스킬은 skillbrew init --force 로 갱신하세요."));
      }
      continue;
    }

    const skill = registry.skills.find((s) => s.id === entry.id);
    if (!skill) {
      console.log(chalk.dim(`  • ${entry.id} (${entry.target}) — 레지스트리에 없어 건너뜀`));
      continue;
    }

    const missingFile = entry.files.some((f) => {
      const abs = isAbsolute(f) ? f : join(projectRoot, f);
      return !existsSync(abs);
    });

    if (skill.version === entry.version && !missingFile) {
      upToDateCount++;
      continue;
    }

    if (opts.check) {
      const reason = missingFile && skill.version === entry.version ? " (누락 파일 복구 필요)" : "";
      console.log(chalk.yellow(`  ↑ ${entry.id} (${entry.target}) ${entry.version} → ${skill.version}${reason}`));
      outdatedCount++;
      continue;
    }

    const baseDir = resolveEntryBaseDir(entry, isGlobal, projectRoot);
    if (!baseDir) {
      console.error(chalk.red(`  ✗ [${entry.id} → ${entry.target}] 설치 경로를 확인할 수 없습니다.`));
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
      }
      for (const [rel, content] of files) {
        const dest = join(baseDir, skill.id, rel);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, content, { flag: "w" });
        installedFiles.push(dest);
      }
    } catch (error) {
      console.error(chalk.red(`  ✗ [${entry.id} → ${entry.target}] ${(error as Error).message}`));
      failCount++;
      continue;
    }

    const nextEntry: InstalledSkill = {
      id: skill.id,
      version: skill.version,
      target: entry.target,
      files: installedFiles.map((f) => (isGlobal ? f : f.replace(resolve(projectRoot) + "/", ""))),
      installedAt: new Date().toISOString(),
    };
    if (isGlobal) upsertGlobalInstalled(nextEntry);
    else upsertInstalled(projectRoot, nextEntry);

    console.log(chalk.green(`  ✓ [${entry.target}] ${skill.name} ${entry.version} → ${skill.version}`));
    upgradedCount++;
  }

  if (opts.check) {
    if (outdatedCount === 0) {
      console.log(chalk.green(`✓ 모든 스킬(${upToDateCount}개)이 최신 버전입니다.\n`));
    } else {
      console.log(
        chalk.dim(
          `\n업데이트 가능: ${outdatedCount}개 (최신: ${upToDateCount}개) · 실행: skillbrew upgrade${isGlobal ? " --global" : ""}\n`
        )
      );
    }
    return;
  }

  console.log(
    chalk.dim(
      `\n완료: ${upgradedCount}개 업데이트, ${upToDateCount}개 최신${failCount ? chalk.red(`, ${failCount}개 실패`) : ""}\n`
    )
  );
  if (failCount > 0) process.exitCode = 1;
}
