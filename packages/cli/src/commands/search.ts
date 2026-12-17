import chalk from "chalk";
import type { Skill } from "@skillbrew/registry";
import { detectLocale, localizedDescription } from "../lib/locale.js";
import { activeRegistry } from "../lib/remote.js";

interface SearchOptions {
  limit?: string;
  page?: string;
  all?: boolean;
  lang?: string;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number | null {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) return null;
  const n = Number.parseInt(raw, 10);
  return n >= 1 ? n : null;
}

function scoreSkill(skill: Skill, fullQuery: string, terms: string[]): number {
  const id = skill.id.toLowerCase();
  const name = skill.name.toLowerCase();
  const desc = skill.description.toLowerCase();
  const localized = [skill.descriptionKo, skill.descriptionJa, skill.descriptionZh]
    .filter((v): v is string => Boolean(v))
    .map((v) => v.toLowerCase());
  const tags = skill.tags.map((t) => t.toLowerCase());

  let score = 0;
  if (id === fullQuery || name === fullQuery) score += 1000;
  else if (id.includes(fullQuery) || name.includes(fullQuery)) score += 300;

  for (const term of terms) {
    if (id.includes(term)) score += 120;
    if (name.includes(term)) score += 100;
    if (tags.some((t) => t === term)) score += 90;
    else if (tags.some((t) => t.includes(term))) score += 50;
    if (localized.some((d) => d.includes(term))) score += 30;
    if (desc.includes(term)) score += 25;
  }
  return score;
}

export async function runSearch(keywords: string[], opts: SearchOptions = {}): Promise<void> {
  const limit = parsePositiveInt(opts.limit, 10);
  const page = parsePositiveInt(opts.page, 1);
  if (limit === null || page === null) {
    console.error(chalk.red("✗ --limit 와 --page 는 1 이상의 정수여야 합니다."));
    process.exitCode = 1;
    return;
  }

  const terms = keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  const queryLabel = keywords.join(" ").trim();
  const fullQuery = queryLabel.toLowerCase();
  if (terms.length === 0) {
    console.error(chalk.red("✗ 검색 키워드를 입력해 주세요."));
    process.exitCode = 1;
    return;
  }

  const { registry } = await activeRegistry();
  const matched = registry.skills.filter((s) => {
    const fields = [s.id, s.name, s.description, s.descriptionKo, s.descriptionJa, s.descriptionZh, ...s.tags]
      .filter((v): v is string => Boolean(v))
      .map((v) => v.toLowerCase());
    return terms.every((term) => fields.some((f) => f.includes(term)));
  });

  if (matched.length === 0) {
    console.log(chalk.yellow(`"${queryLabel}" 에 해당하는 스킬이 없습니다.`));
    process.exitCode = 1;
    return;
  }

  const results = matched
    .map((skill) => ({ skill, score: scoreSkill(skill, fullQuery, terms) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.skill.stars ?? 0) - (a.skill.stars ?? 0) ||
        a.skill.id.localeCompare(b.skill.id)
    )
    .map((entry) => entry.skill);

  const start = opts.all ? 0 : (page - 1) * limit;
  if (start >= results.length) {
    const totalPages = Math.ceil(results.length / limit);
    console.log(
      chalk.yellow(`총 ${results.length}개 결과만 있습니다. 1~${totalPages} 페이지를 지정해 주세요.`)
    );
    process.exitCode = 1;
    return;
  }

  const slice = opts.all ? results : results.slice(start, start + limit);
  const end = start + slice.length;
  const locale = detectLocale(opts.lang);

  console.log(
    chalk.bold(`\n🔍 "${queryLabel}" 검색 결과 ${results.length}개 (${start + 1}~${end}번 표시)\n`)
  );

  for (let i = 0; i < slice.length; i++) {
    const s = slice[i];
    const namePart = s.name.toLowerCase() !== s.id.toLowerCase() ? ` · ${s.name}` : "";
    const starPart = s.stars ? ` ${chalk.yellow(`★ ${s.stars.toLocaleString()}`)}` : "";
    console.log(`  ${start + i + 1}. ${chalk.cyan.bold(s.id)}${namePart}${starPart}`);
    console.log(`     ${chalk.dim(`[${s.tags.join(", ")}]`)}`);
    const loc = localizedDescription(s, locale);
    if (loc) {
      console.log(`     ${chalk.bold(loc.label)} ${loc.text}`);
    }
    console.log(`     ${chalk.dim("EN")} ${s.description}`);
  }

  if (!opts.all && end < results.length) {
    const remaining = results.length - end;
    console.log(
      chalk.dim(
        `\n총 ${results.length}개 중 ${start + 1}~${end}번 표시 (남은 결과 ${remaining}개) · 더 보기: skillbrew search ${queryLabel} --page ${page + 1} (전체: --all)`
      )
    );
  }
  console.log(
    chalk.dim(
      `\n상세: skillbrew info <id> | 설치: skillbrew add <id> --target <claude|cursor|windsurf|codex|antigravity|gemini|copilot|opencode|cline|roo|kiro|pi|hermes|harness|custom>\n`
    )
  );
}
