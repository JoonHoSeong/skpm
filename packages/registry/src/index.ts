import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  RegistrySchema,
  SkillSchema,
  TargetSchema,
  Registry,
  Skill,
  Target,
  TARGET_PATHS,
  GLOBAL_TARGET_PATHS,
  SUPPORTED_TARGETS,
  PORTABLE_SKILL_TARGETS,
} from "./schema";

/**
 * registry.json 위치를 런타임에 탐색한다.
 * 우선순위:
 *   1. SKPM_REGISTRY_DIR 환경변수
 *   2. 모듈 위치부터 상위로 올라가며 registry.json 확인
 *      (패키지 자체 / 모노레포 / node_modules 링크 / dist 번들)
 */
function resolveRegistryPath(): string {
  if (process.env.SKPM_REGISTRY_DIR) {
    const p = join(process.env.SKPM_REGISTRY_DIR, "registry.json");
    if (existsSync(p)) return p;
  }
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, "registry.json");
    if (existsSync(candidate)) return candidate;
    const nm = join(dir, "node_modules/@skillbrew/registry/registry.json");
    if (existsSync(nm)) return nm;
    dir = dirname(dir);
  }
  throw new Error(
    "registry.json 을 찾을 수 없습니다. SKPM_REGISTRY_DIR 환경변수로 경로를 지정해 주세요."
  );
}

export {
  RegistrySchema,
  SkillSchema,
  TargetSchema,
  TARGET_PATHS,
  GLOBAL_TARGET_PATHS,
  SUPPORTED_TARGETS,
  PORTABLE_SKILL_TARGETS,
};
export type { Registry, Skill, Target };

/**
 * registry.json 을 Zod로 검증하여 반환.
 * 스키마가 깨진 경우 빌드/설치 시점에 즉시 실패시킨다 (fail fast).
 */
export function loadRegistry(): Registry {
  const raw = JSON.parse(readFileSync(resolveRegistryPath(), "utf8"));
  const parsed = RegistrySchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - [${i.path.join(".")}] ${i.message}`)
      .join("\n");
    throw new Error(`Invalid registry.json:\n${issues}`);
  }
  return parsed.data;
}

/** ID로 스킬 하나를 조회 */
export function getSkill(id: string): Skill | undefined {
  return loadRegistry().skills.find((s) => s.id === id);
}

/** 키워드로 스킬 검색 (이름 · 설명 · 태그 매칭, 대소문자 무시) */
export function searchSkills(keyword: string): Skill[] {
  const q = keyword.toLowerCase();
  return loadRegistry().skills.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.tags.some((t) => t.toLowerCase().includes(q))
  );
}

/**
 * 스킬 설치 시 실제로 기록될 경로(상대)를 계산한다.
 * @param skill 대상 스킬
 * @param target 설치 타깃
 * @param opts.global true 면 전역(~) 경로 기준
 * @param opts.customBase target === "custom" 일 때의 기준 디렉터리
 */
export function resolveInstallPaths(
  skill: Skill,
  target: Target,
  opts: { global?: boolean; customBase?: string } = {}
): string[] {
  const base =
    target === "custom"
      ? (opts.customBase ?? ".skpm/skills")
      : opts.global
        ? GLOBAL_TARGET_PATHS[target]
        : TARGET_PATHS[target];
  return skill.files.map((f) => `${base}/${skill.id}/${f}`);
}

export * from "./inventory";
export * from "./security";
export * from "./security-extended";
