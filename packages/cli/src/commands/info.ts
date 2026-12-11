import chalk from "chalk";
import { resolveInstallPaths, TARGET_PATHS, type Target } from "@skpm/registry";
import { findSkill } from "../lib/remote.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveSkillsDir } from "../lib/skills-dir.js";

export function runInfo(id: string): void {
  const skill = findSkill(id);
  if (!skill) {
    console.error(chalk.red(`✗ "${id}" 스킬을 찾을 수 없습니다. skpm search 로 검색해 보세요.`));
    process.exitCode = 1;
    return;
  }

  console.log(chalk.bold(`\n📦 ${skill.name} `) + chalk.dim(`v${skill.version} · by ${skill.author}`));
  console.log(`\n  ${skill.description}\n`);
  if (skill.longDescription) {
    console.log(indent(skill.longDescription, 4) + "\n");
  }

  console.log(chalk.bold("  Tags     ") + skill.tags.join(", "));
  console.log(chalk.bold("  Repo     ") + skill.repoUrl);
  console.log(
    chalk.bold("  Targets  ") +
      skill.targets.map((t) => (t === "claude" ? chalk.green(t) : t)).join(", ")
  );

  console.log(chalk.bold("\n  Files (원본)"));
  const skillsDir = resolveSkillsDir();
  for (const f of skill.files) {
    const abs = join(skillsDir, skill.id, f);
    const size = existsSync(abs)
      ? `${(readFileSync(abs).byteLength / 1024).toFixed(1)}KB`
      : chalk.red("missing");
    console.log(`   - ${f}  ${chalk.dim(`(${size})`)}`);
  }

  console.log(chalk.bold("\n  설치 시 기록될 경로"));
  for (const target of skill.targets) {
    const base = target === "custom" ? ".skpm/skills" : TARGET_PATHS[target as Exclude<Target, "custom">];
    console.log(chalk.dim(`   [${target}] ${base}/`));
    for (const p of resolveInstallPaths(skill, target)) {
      console.log(`     ${p}`);
    }
  }
  console.log(
    chalk.dim(`\n  설치: npx skpm add ${skill.id} --target ${skill.targets[0]}\n`)
  );
}

function indent(text: string, n: number): string {
  const pad = " ".repeat(n);
  return text
    .split("\n")
    .map((l) => (l.trim() === "" ? "" : pad + l))
    .join("\n");
}
