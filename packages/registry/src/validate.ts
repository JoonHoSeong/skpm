/**
 * registry.json 검증 스크립트 — `pnpm --filter @skillbrew/registry test`
 */
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadRegistry } from "./index.js";

const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const registry = loadRegistry();

let failures = 0;

for (const skill of registry.skills) {
  for (const file of skill.files) {
    const abs = join(pkgRoot, "skills", skill.id, file);
    if (!existsSync(abs)) {
      console.error(`✗ ${skill.id}: 파일 없음 → ${abs}`);
      failures++;
    }
  }
}

const ids = new Set<string>();
let koCount = 0;
for (const skill of registry.skills) {
  if (ids.has(skill.id)) {
    console.error(`✗ 중복 ID: ${skill.id}`);
    failures++;
  }
  ids.add(skill.id);
  if (skill.descriptionKo) koCount++;
}
console.log(
  `  한국어 요약: ${koCount}/${registry.skills.length}개 (${Math.round((koCount / registry.skills.length) * 100)}%)`
);

if (failures > 0) {
  process.exit(1);
}

console.log(
  `✓ registry.json 유효 — 스킬 ${registry.skills.length}개, 모든 files 존재 확인 완료`
);
