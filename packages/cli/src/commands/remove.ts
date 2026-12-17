import chalk from "chalk";
import { existsSync, mkdirSync, readdirSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { readLog, readGlobalLog, writeLog } from "../lib/install-log.js";

interface RemoveOptions {
  global?: boolean;
}

/** 빈 디렉터리 정리 (설치 파일 삭제 후 잔여 폴더 제거) */
function cleanEmptyDirs(dir: string): void {
  try {
    if (readdirSync(dir).length === 0) rmdirSync(dir);
  } catch {
    // 무시
  }
}

/**
 * skillbrew remove — 설치된 스킬 파일과 기록 제거
 *   skillbrew remove <skill-id...> [--global]
 */
export function runRemove(ids: string[], opts: RemoveOptions): void {
  const projectRoot = process.cwd();
  const log = opts.global ? readGlobalLog() : readLog(projectRoot);
  const scope = opts.global ? "전역(~)" : "프로젝트";

  let ok = 0;
  let fail = 0;

  for (const id of ids) {
    const entries = log.skills.filter((s) => s.id === id);
    if (entries.length === 0) {
      console.error(chalk.yellow(`⚠ [${scope}] "${id}" 설치 기록이 없습니다.`));
      fail++;
      continue;
    }

    for (const entry of entries) {
      let removedFiles = 0;
      for (const rel of entry.files) {
        // 전역 설치는 절대 경로, 프로젝트 설치는 상대 경로로 기록됨
        const p = isAbsolute(rel) ? rel : join(projectRoot, rel);
        if (existsSync(p)) {
          rmSync(p);
          removedFiles++;
          cleanEmptyDirs(join(p, ".."));
        }
      }
      log.skills = log.skills.filter(
        (s) => !(s.id === entry.id && s.target === entry.target)
      );
      console.log(
        chalk.green(`✓ [${scope}] ${entry.id} (${entry.target}) 제거 — 파일 ${removedFiles}개`)
      );
      ok++;
    }
  }

  if (opts.global) {
    const dir = join(homedir(), ".skpm");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "installed.json"), JSON.stringify(log, null, 2) + "\n");
  } else {
    writeLog(projectRoot, log);
  }

  console.log(
    chalk.dim(`\n완료: ${ok}개 제거${fail ? chalk.red(`, ${fail}개 실패`) : ""}\n`)
  );
  if (ok === 0) process.exitCode = 1;
}
