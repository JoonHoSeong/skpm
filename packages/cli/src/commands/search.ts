import chalk from "chalk";
import { activeRegistry } from "../lib/remote.js";
import { renderTable, truncate } from "../lib/table.js";

export async function runSearch(keyword: string): Promise<void> {
  const { registry } = await activeRegistry();
  const q = keyword.toLowerCase();
  const results = registry.skills.filter(s =>
    [s.name, s.description, s.descriptionKo, ...s.tags].some(value => value?.toLowerCase().includes(q))
  );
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
  console.log(chalk.dim(`\n상세: skillbrew info <id> | 설치: skillbrew add <id> --target <claude|cursor|windsurf|codex|antigravity|gemini|copilot|opencode|cline|roo|kiro|pi|hermes|harness|custom>\n`));
}
