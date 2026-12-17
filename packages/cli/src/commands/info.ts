import chalk from "chalk";
import { PORTABLE_SKILL_TARGETS, resolveInstallPaths, TARGET_PATHS, type Target } from "@skillbrew/registry";
import { detectLocale, localizedDescription } from "../lib/locale.js";
import { activeRegistry } from "../lib/remote.js";

export async function runInfo(id: string, opts: { lang?: string } = {}): Promise<void> {
  const { registry } = await activeRegistry();
  const skill = registry.skills.find(s => s.id === id);
  if (!skill) {
    console.error(chalk.red(`✗ "${id}" 스킬을 찾을 수 없습니다. skillbrew search 로 검색해 보세요.`));
    process.exitCode = 1;
    return;
  }

  console.log(chalk.bold(`\n📦 ${skill.name} `) + chalk.dim(`v${skill.version} · by ${skill.author}`));
  const loc = localizedDescription(skill, detectLocale(opts.lang));
  if (loc) {
    console.log(`\n  ${chalk.bold(loc.label)} ${loc.text}`);
    console.log(`  ${chalk.dim("EN")} ${skill.description}\n`);
  } else {
    console.log(`\n  ${skill.description}\n`);
  }
  if (skill.longDescription) {
    console.log(indent(skill.longDescription, 4) + "\n");
  }

  console.log(chalk.bold("  Tags     ") + skill.tags.join(", "));
  console.log(chalk.bold("  Repo     ") + skill.repoUrl);
  console.log(
    chalk.bold("  Targets  ") +
      skill.targets.map((t) => (t === "claude" ? chalk.green(t) : t)).join(", ")
  );
  if (skill.files.includes("SKILL.md")) {
    const extraPortable = PORTABLE_SKILL_TARGETS.filter((t) => !skill.targets.includes(t));
    if (extraPortable.length > 0) {
      console.log(chalk.bold("  Portable ") + extraPortable.join(", ") + chalk.dim(" (SKILL.md 호환)"));
    }
  }

  console.log(chalk.bold("\n  Files (원본)"));
  for (const f of skill.files) console.log("   - " + f);
  console.log(chalk.bold("\n  설치 시 기록될 경로"));
  for (const target of skill.targets) {
    const base = target === "custom" ? ".skpm/skills" : TARGET_PATHS[target as Exclude<Target, "custom">];
    console.log(chalk.dim(`   [${target}] ${base}/`));
    for (const p of resolveInstallPaths(skill, target)) {
      console.log(`     ${p}`);
    }
  }
  console.log(
    chalk.dim(`\n  설치: npx @skillbrew/cli add ${skill.id} --target ${skill.targets[0]}\n`)
  );
}

function indent(text: string, n: number): string {
  const pad = " ".repeat(n);
  return text
    .split("\n")
    .map((l) => (l.trim() === "" ? "" : pad + l))
    .join("\n");
}
