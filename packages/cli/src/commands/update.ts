import chalk from "chalk";
import { fetchRemoteRegistry, readConfig, writeConfig } from "../lib/remote.js";

interface UpdateOptions {
  url?: string;
}

/**
 * skpm update — 원격 레지스트리 메타데이터 갱신
 *   skpm update --url <registry.json URL>   (최초 1회: URL 등록 + 가져오기)
 *   skpm update                             (등록된 URL로 재가져오기)
 */
export async function runUpdate(opts: UpdateOptions): Promise<void> {
  const cfg = readConfig();
  const url = opts.url ?? cfg.registryUrl;

  if (!url) {
    console.error(
      chalk.red("✗ 레지스트리 URL이 설정되지 않았습니다.") +
        chalk.dim("\n  사용법: skpm update --url <registry.json URL>") +
        chalk.dim("\n  예: skpm update --url https://raw.githubusercontent.com/<owner>/<repo>/main/packages/registry/registry.json")
    );
    process.exitCode = 1;
    return;
  }

  console.log(chalk.dim(`\n원격 레지스트리 갱신 중… ${url}\n`));
  let remote;
  try {
    remote = await fetchRemoteRegistry(url);
  } catch (e) {
    console.error(chalk.red(`✗ ${(e as Error).message}`));
    process.exitCode = 1;
    return;
  }

  // URL 영구 등록
  writeConfig({ ...cfg, registryUrl: url });

  // 번들 스냅샷과 비교해 보고
  let localIds = new Set<string>();
  try {
    const { loadRegistry } = await import("@skpm/registry");
    localIds = new Set(loadRegistry().skills.map((s) => s.id));
  } catch {
    // 번들 없음 무시
  }
  const added = remote.skills.filter((s) => !localIds.has(s.id));
  const removed = [...localIds].filter((id) => !remote.skills.some((s) => s.id === id));

  console.log(chalk.green(`✓ 갱신 완료 — 원격 스킬 ${remote.skills.length.toLocaleString()}개`));
  if (added.length > 0) {
    console.log(chalk.cyan(`  + 신규 ${added.length}개 (번들 대비): ${added.slice(0, 5).map((s) => s.id).join(", ")}${added.length > 5 ? "…" : ""}`));
  }
  if (removed.length > 0) {
    console.log(chalk.yellow(`  - 번들에만 있는 ${removed.length}개 (레지스트리에서 제거됨)`));
  }
  console.log(chalk.dim("\n  이후 search/info/add 는 이 캐시를 사용합니다.\n"));
}
