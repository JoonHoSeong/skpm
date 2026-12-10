import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

/** 프로젝트 루트에 기록되는 설치 로그 파일명 */
export const LOG_FILE = ".skpm.json";

export interface InstalledSkill {
  id: string;
  version: string;
  target: string;
  /** 설치된 파일 경로들 (프로젝트 루트 기준 상대 경로) */
  files: string[];
  installedAt: string;
}

interface LogShape {
  skills: InstalledSkill[];
}

function logPath(projectRoot: string): string {
  return join(resolve(projectRoot), LOG_FILE);
}

export function readLog(projectRoot: string): LogShape {
  const p = logPath(projectRoot);
  if (!existsSync(p)) return { skills: [] };
  try {
    const parsed = JSON.parse(readFileSync(p, "utf8"));
    if (Array.isArray(parsed?.skills)) return parsed as LogShape;
  } catch {
    // 손상된 로그는 무시하고 초기화
  }
  return { skills: [] };
}

export function writeLog(projectRoot: string, log: LogShape): void {
  writeFileSync(logPath(projectRoot), JSON.stringify(log, null, 2) + "\n");
}

export function upsertInstalled(
  projectRoot: string,
  entry: InstalledSkill
): void {
  const log = readLog(projectRoot);
  const idx = log.skills.findIndex(
    (s) => s.id === entry.id && s.target === entry.target
  );
  if (idx >= 0) log.skills[idx] = entry;
  else log.skills.push(entry);
  writeLog(projectRoot, log);
}

/** 전역 설치 기록 (~/.skpm/installed.json) */
function globalLogPath(): string {
  return join(homedir(), ".skpm", "installed.json");
}

export function readGlobalLog(): LogShape {
  const p = globalLogPath();
  if (!existsSync(p)) return { skills: [] };
  try {
    const parsed = JSON.parse(readFileSync(p, "utf8"));
    if (Array.isArray(parsed?.skills)) return parsed as LogShape;
  } catch {
    // 손상 시 초기화
  }
  return { skills: [] };
}

export function upsertGlobalInstalled(entry: InstalledSkill): void {
  const log = readGlobalLog();
  const idx = log.skills.findIndex(
    (s) => s.id === entry.id && s.target === entry.target
  );
  if (idx >= 0) log.skills[idx] = entry;
  else log.skills.push(entry);
  mkdirSync(dirname(globalLogPath()), { recursive: true });
  writeFileSync(globalLogPath(), JSON.stringify(log, null, 2) + "\n");
}
