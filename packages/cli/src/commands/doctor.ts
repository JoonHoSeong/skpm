import chalk from "chalk";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { readGlobalLog, readLog, type InstalledSkill } from "../lib/install-log.js";
import { cachedRegistryInfo } from "../lib/remote.js";
import { detectAgents, readMetaSkillTemplate } from "./init.js";

function inspectMetaSkills(
  entries: InstalledSkill[],
  baseRoot: string,
  template: string,
  scopeLabel: string,
  globalFlag: string
) {
  const meta = entries.filter((e) => e.id === "skillbrew");
  if (meta.length === 0) {
    console.log(`  ${scopeLabel}: ${chalk.dim("미등록")} (등록: skillbrew init${globalFlag})`);
    return;
  }
  const outdated: string[] = [];
  for (const entry of meta) {
    const file = entry.files[0];
    if (!file) {
      outdated.push(entry.target);
      continue;
    }
    const abs = isAbsolute(file) ? file : join(baseRoot, file);
    if (!existsSync(abs) || readFileSync(abs, "utf8") !== template) {
      outdated.push(entry.target);
    }
  }
  if (outdated.length === 0) {
    console.log(
      `  ${scopeLabel}: ${chalk.green(`✓ 최신 (${meta.map((m) => m.target).join(", ")})`)}`
    );
  } else {
    console.log(
      `  ${scopeLabel}: ${chalk.yellow(`⚠ 갱신 필요 (${outdated.join(", ")})`)} → skillbrew init${globalFlag} --force`
    );
  }
}

export function runDoctor(cliVersion: string): void {
  const projectRoot = process.cwd();
  const home = homedir();
  const projectAgents = detectAgents(projectRoot, false);
  const globalAgents = detectAgents(home, true);
  const projectSkills = readLog(projectRoot).skills;
  const globalSkills = readGlobalLog().skills;
  const template = readMetaSkillTemplate();
  const cache = cachedRegistryInfo();

  console.log(chalk.bold(`\n🩺 Skillbrew Doctor (CLI v${cliVersion})\n`));

  console.log(chalk.bold("에이전트 감지"));
  console.log(`  프로젝트 (${projectRoot}): ${projectAgents.length ? chalk.cyan(projectAgents.join(", ")) : chalk.dim("없음")}`);
  console.log(`  전역 (~): ${globalAgents.length ? chalk.cyan(globalAgents.join(", ")) : chalk.dim("없음")}`);

  console.log(chalk.bold("\n메타 스킬 (skillbrew)"));
  inspectMetaSkills(projectSkills, projectRoot, template, "프로젝트", "");
  inspectMetaSkills(globalSkills, home, template, "전역 (~)", " --global");

  const projectPkgCount = projectSkills.filter((s) => s.id !== "skillbrew").length;
  const globalPkgCount = globalSkills.filter((s) => s.id !== "skillbrew").length;
  console.log(chalk.bold("\n설치된 스킬"));
  console.log(`  프로젝트: ${projectPkgCount}개 · 전역: ${globalPkgCount}개`);

  console.log(chalk.bold("\n레지스트리 캐시"));
  console.log(`  URL: ${cache.url}`);
  if (cache.cached) {
    console.log(
      `  상태: ${chalk.green("✓ 캐시됨")} (${cache.skillCount}개 스킬 · updatedAt: ${cache.updatedAt})`
    );
  } else {
    console.log(`  상태: ${chalk.yellow("미캐시")} (실행: skillbrew update)`);
  }
  console.log();
}
