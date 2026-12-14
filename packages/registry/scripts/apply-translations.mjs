#!/usr/bin/env node
/**
 * 번역 캐시(translations.json)를 registry.json에 반영
 *
 * translations.json 형식: { "<manifest hash>": { "ja": "...", "zh": "..." } }
 * - 이미 값이 있는 필드는 건드리지 않는다 (idempotent)
 * - manifest에 없는 해시는 경고 후 무시
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const REGISTRY_PATH = join(PKG_ROOT, "registry.json");
const CACHE_PATH = join(PKG_ROOT, "translations.json");
const MANIFEST_PATH = join(PKG_ROOT, "translation-manifest.json");

if (!existsSync(CACHE_PATH)) {
  console.log("translations.json 이 없습니다 — 반영할 번역이 없습니다.");
  process.exit(0);
}

const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));
const cache = JSON.parse(readFileSync(CACHE_PATH, "utf8"));
const manifest = existsSync(MANIFEST_PATH)
  ? JSON.parse(readFileSync(MANIFEST_PATH, "utf8"))
  : { items: [] };

const knownHashes = new Set(manifest.items.map((i) => i.hash));
const fields = { ja: "descriptionJa", zh: "descriptionZh" };

let filled = 0;
let skippedUnknown = 0;

// manifest의 text↔hash 매핑으로 registry의 설명 문장을 키와 일치시킨다
const hashByText = new Map(manifest.items.map((i) => [i.text, i.hash]));

for (const s of registry.skills) {
  const hash = hashByText.get(s.description);
  if (!hash) continue;
  const entry = cache[hash];
  if (!entry) continue;
  for (const [lang, field] of Object.entries(fields)) {
    if (s[field]) continue;
    if (entry[lang]) {
      s[field] = entry[lang];
      filled++;
    }
  }
}

for (const hash of Object.keys(cache)) {
  if (!knownHashes.has(hash)) skippedUnknown++;
}

registry.updatedAt = new Date().toISOString();
writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2) + "\n");

const n = registry.skills.length;
console.log(`✓ 반영 완료: ${filled}개 필드 채움`);
console.log(
  `  ja: ${registry.skills.filter((s) => s.descriptionJa).length}/${n} (${Math.round((registry.skills.filter((s) => s.descriptionJa).length / n) * 100)}%)`
);
console.log(
  `  zh: ${registry.skills.filter((s) => s.descriptionZh).length}/${n} (${Math.round((registry.skills.filter((s) => s.descriptionZh).length / n) * 100)}%)`
);
if (skippedUnknown > 0) console.log(`  ⚠ manifest에 없는 캐시 키 ${skippedUnknown}개 (무시)`);
