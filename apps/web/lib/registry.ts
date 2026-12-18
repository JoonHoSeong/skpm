/**
 * 서버 전용 — packages/registry 의 데이터를 읽는 레이어
 * (빌드 시점 SSG에서만 실행되므로 클라이언트 번들에 포함되지 않는다)
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadRegistry, type Skill } from "@skillbrew/registry";

function registryRoot(): string {
  if (process.env.SKPM_REGISTRY_DIR) return process.env.SKPM_REGISTRY_DIR;
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, "packages/registry/registry.json"))) {
      return join(dir, "packages/registry");
    }
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  throw new Error("packages/registry 를 찾을 수 없습니다.");
}

export function getRegistry(): { skills: Skill[]; updatedAt: string } {
  void registryRoot; // 루트 탐색은 loadRegistry 내부에서 수행됨 (에러 메시지 일관성용)
  const reg = loadRegistry();
  return { skills: reg.skills, updatedAt: reg.updatedAt };
}

export function getSkills(): Skill[] {
  return getRegistry().skills;
}
