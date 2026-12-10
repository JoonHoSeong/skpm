import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 스킬 원본 파일들이 담긴 디렉터리(skills/)를 찾는다.
 * 우선순위:
 *   1. SKPM_REGISTRY_DIR 환경변수
 *   2. 번들 위치(dist/)부터 상위로 올라가며 dist/skills 확인
 *   3. 상위 node_modules/@skpm/registry/skills 확인 (개발 워크스페이스)
 */
export function resolveSkillsDir(): string {
  if (process.env.SKPM_REGISTRY_DIR) {
    const p = join(process.env.SKPM_REGISTRY_DIR, "skills");
    if (existsSync(p)) return p;
  }

  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    // dist 번들 안에 skills 가 함께 패키징된 경우
    const bundled = join(dir, "skills");
    if (existsSync(join(bundled, "commit-crafter/SKILL.md"))) return bundled;

    // node_modules 워크스페이스 링크를 통한 경우
    const nm = join(dir, "node_modules/@skpm/registry/skills");
    if (existsSync(join(nm, "commit-crafter/SKILL.md"))) return nm;

    dir = dirname(dir);
  }

  throw new Error(
    "스킬 원본 디렉터리를 찾을 수 없습니다. SKPM_REGISTRY_DIR 환경변수로 @skpm/registry 패키지 경로를 지정해 주세요."
  );
}
