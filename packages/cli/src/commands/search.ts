import chalk from "chalk";
import { activeRegistry, searchSkillsLocal } from "../lib/remote.js";
import { renderTable, truncate } from "../lib/table.js";

export function runSearch(keyword: string): void {
  const { source } = activeRegistry();
  if (source === "remote-cache") {
    console.log(chalk.dim("(원격 캐시 레지스트리 사용 — 최신 상태는 skpm update 로 갱신 가능)"));
  }
  const results = searchSkillsLocal(keyword);

  if (results.length === 0) {
    console.log(chalk.yellow(`"${keyword}" 에 해당하는 스킬이 없습니다.`));
    process.exitCode = 1;
    return;
  }

  console.log(
    chalk.bold(`\n🔍 "${keyword}" 검색 결과 ${results.length}개\n`)
  );
  console.log(
    renderTable(
      [
        { header: "id" },
        { header: "name" },
        { header: "tags" },
        { header: "description" },
      ],
      results.map((s) => [
        chalk.cyan(s.id),
        s.name,
        truncate(s.tags.join(", "), 24),
        truncate(s.description, 52),
      ])
    )
  );
  console.log(chalk.dim(`\n상세: skpm info <id> | 설치: skpm add <id> --target <claude|cursor|windsurf|codex|custom>\n`));
}
