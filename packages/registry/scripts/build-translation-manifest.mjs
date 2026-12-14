#!/usr/bin/env node
/**
 * 번역 대상 manifest 생성
 *
 * 고유 설명 문장만 뽑아 반복 횟수 내림차순으로 정렬하고, 각 문장에 해시 키를 부여한다.
 * 번역가는 index로 참조하고, apply-translations.mjs 가 해시로 registry에 반영한다.
 * (텍스트 원문을 손으로 복사해 나가는 과정에서 생기는 불일치를 원천 차단)
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const REGISTRY_PATH = join(PKG_ROOT, "registry.json");
const MANIFEST_PATH = join(PKG_ROOT, "translation-manifest.json");

/** 번역할价值가 없는 설명 패턴 (플레이스홀더/라이선스/코드 유입) */
const JUNK = /^(Replace with description|Apache License|MIT License|Copyright|\/\/|import |from |#\s|```)/;

const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));

// 언어별로 미번역인 스킬들의 설명을 모은다
const targets = [
  ["ja", "descriptionJa"],
  ["zh", "descriptionZh"],
];

const byText = new Map(); // text → {count, langs:Set}
for (const [, field] of targets) {
  for (const s of registry.skills) {
    if (s[field]) continue;
    const text = s.description;
    if (!text || text.trim().length < 3) continue;
    if (!byText.has(text)) byText.set(text, { count: 0, langs: new Set() });
    const e = byText.get(text);
    e.count++;
    e.langs.add(field === "descriptionJa" ? "ja" : "zh");
  }
}

const items = [...byText.entries()]
  .filter(([text]) => !JUNK.test(text.trim()))
  .map(([text, meta]) => ({
    hash: createHash("sha1").update(text).digest("hex").slice(0, 12),
    count: meta.count,
    langs: [...meta.langs].sort(),
    text,
  }))
  .sort((a, b) => b.count - a.count || a.hash.localeCompare(b.hash));

writeFileSync(MANIFEST_PATH, JSON.stringify({ generatedAt: new Date().toISOString(), items }, null, 1) + "\n");

const totalSkills = items.reduce((acc, i) => acc + i.count, 0);
console.log(`✓ manifest: 고유 문장 ${items.length}개 (해당 스킬 ${totalSkills}건)`);
console.log(`  ja 대상: ${items.filter((i) => i.langs.includes("ja")).length}문장`);
console.log(`  zh 대상: ${items.filter((i) => i.langs.includes("zh")).length}문장`);
console.log(`  건너뛴 junk: ${[...byText.keys()].filter((t) => JUNK.test(t.trim())).length}문장`);
