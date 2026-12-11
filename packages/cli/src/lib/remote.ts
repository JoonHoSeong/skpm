/**
 * 원격 레지스트리 지원
 *
 * - ~/.skpm/config.json 에 registryUrl 을 등록하면 `skpm update` 로 최신 메타데이터를
 *   ~/.skpm/cache/registry.json 에 받아온다. 이후 search/info/add 는 캐시를 우선 사용.
 * - add 시 스킬 파일이 로컬 번들에 없으면 업스트림 GitHub raw 에서 내려받아
 *   ~/.skpm/cache/files/ 에 캐시한다 (npm 재배포 없이 새 스킬 설치 가능).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { loadRegistry, RegistrySchema, type Registry, type Skill } from "@skpm/registry";
import { resolveSkillsDir } from "./skills-dir.js";

const SKPM_HOME = join(homedir(), ".skpm");
const CONFIG_FILE = join(SKPM_HOME, "config.json");
const CACHE_DIR = join(SKPM_HOME, "cache");

export interface SkpmConfig {
  /** 원격 registry.json URL (GitHub raw 등) */
  registryUrl?: string;
}

export function readConfig(): SkpmConfig {
  try {
    if (existsSync(CONFIG_FILE)) {
      return JSON.parse(readFileSync(CONFIG_FILE, "utf8")) as SkpmConfig;
    }
  } catch {
    // 손상 시 기본값
  }
  return {};
}

export function writeConfig(cfg: SkpmConfig): void {
  mkdirSync(SKPM_HOME, { recursive: true });
  writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2) + "\n");
}

function cacheFile(): string {
  return join(CACHE_DIR, "registry.json");
}

/** 원격 registry.json 을 받아 검증 후 캐시에 저장 */
export async function fetchRemoteRegistry(url: string): Promise<Registry> {
  const res = await fetch(url, {
    headers: { "User-Agent": "skpm-cli" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`원격 레지스트리 응답 오류 (${res.status})`);
  const parsed = RegistrySchema.safeParse(await res.json());
  if (!parsed.success) {
    throw new Error("원격 registry.json 이 skpm 스키마와 맞지 않습니다.");
  }
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(cacheFile(), JSON.stringify(parsed.data, null, 2) + "\n");
  return parsed.data;
}

function loadCachedRegistry(): Registry | null {
  try {
    if (!existsSync(cacheFile())) return null;
    return RegistrySchema.parse(JSON.parse(readFileSync(cacheFile(), "utf8")));
  } catch {
    return null;
  }
}

/** 활성 레지스트리: 원격 캐시(있으면) > 로컬 번들 스냅샷 */
export function activeRegistry(): { registry: Registry; source: "remote-cache" | "bundled" } {
  const cfg = readConfig();
  if (cfg.registryUrl) {
    const cached = loadCachedRegistry();
    if (cached) return { registry: cached, source: "remote-cache" };
  }
  return { registry: loadRegistry(), source: "bundled" };
}

export function findSkill(id: string): Skill | undefined {
  return activeRegistry().registry.skills.find((s) => s.id === id);
}

export function searchSkillsLocal(keyword: string): Skill[] {
  const q = keyword.toLowerCase();
  return activeRegistry().registry.skills.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      (s.descriptionKo ?? "").includes(q) ||
      s.tags.some((t) => t.toLowerCase().includes(q))
  );
}

/**
 * 스킬 파일 내용 확보 — 로컬 번들 → 파일 캐시 → 업스트림 GitHub raw 순
 */
export async function getSkillFile(skill: Skill, rel: string): Promise<string | null> {
  // 1. 로컬 번들 (npm 패키지에 동봉된 스냅샷)
  try {
    const local = join(resolveSkillsDir(), skill.id, rel);
    if (existsSync(local)) return readFileSync(local, "utf8");
  } catch {
    // 번들 미동봉 환경 무시
  }

  // 2. 파일 캐시
  const cachePath = join(CACHE_DIR, "files", skill.id, rel);
  if (existsSync(cachePath)) return readFileSync(cachePath, "utf8");

  // 3. 업스트림 GitHub raw
  if (!skill.sourcePath) return null;
  const ownerRepo = skill.repoUrl
    .replace(/^https?:\/\/github\.com\//, "")
    .replace(/\.git$/, "");
  const branches = [skill.sourceBranch, "main", "master"].filter(Boolean) as string[];
  for (const b of branches) {
    const url = `https://raw.githubusercontent.com/${ownerRepo}/${b}/${skill.sourcePath}/${rel}`;
    try {
      const r = await fetch(url, {
        headers: { "User-Agent": "skpm-cli" },
        signal: AbortSignal.timeout(20_000),
      });
      if (r.ok) {
        const text = await r.text();
        mkdirSync(dirname(cachePath), { recursive: true });
        writeFileSync(cachePath, text);
        return text;
      }
    } catch {
      // 다음 브랜치 시도
    }
  }
  return null;
}
