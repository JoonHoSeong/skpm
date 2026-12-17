import chalk from "chalk";
import { renderTable } from "../lib/table.js";
import { readLog, readGlobalLog, type InstalledSkill } from "../lib/install-log.js";

function printSection(title: string, skills: InstalledSkill[]) {
  console.log(chalk.bold(`\n${title} ${skills.length}개\n`));
  console.log(
    renderTable(
      [{ header: "id" }, { header: "version" }, { header: "target" }, { header: "files" }],
      skills.map((s) => [
        chalk.cyan(s.id),
        s.version,
        s.target,
        String(s.files.length),
      ])
    )
  );
}

export function runList(): void {
  const projectRoot = process.cwd();
  const project = readLog(projectRoot).skills;
  const global = readGlobalLog().skills;

  if (project.length === 0 && global.length === 0) {
    console.log(
      chalk.yellow("\n설치된 스킬이 없습니다.\n") +
        chalk.dim(
          "설치: npx @skillbrew/cli add <skill-id> --target <target> [--global]\n"
        )
    );
    return;
  }

  if (project.length > 0) {
    printSection(`📋 이 프로젝트 (${projectRoot})`, project);
    console.log(chalk.dim("\n파일 경로 상세: 프로젝트 루트의 .skpm.json\n"));
  }
  if (global.length > 0) {
    printSection("🌐 전역 (~)", global);
    console.log(chalk.dim("\n파일 경로 상세: ~/.skpm/installed.json\n"));
  }
}
