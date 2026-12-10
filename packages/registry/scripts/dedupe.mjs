#!/usr/bin/env node
/**
 * 레지스트리 중복 스킬 제거
 *
 * 판정 기준 (두 가지 패스):
 *   A. contentHash(파일 내용 해시)가 완전히 같은 스킬들
 *   B. 같은 repoUrl + 정규화된 이름 같음(숫자 접미사 제거) + SKILL.md 내용 같음
 *
 * 그룹 내 대표 1개만 남기고 나머지는 registry.json 에서 제거 + skills/<id> 디렉터리 삭제.
 * 대표 선정 우선순위: curated > 접미사 없는 id > 더 짧은 id
 */
import {
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
  readdirSync,
  statSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const REGISTRY_PATH = join(PKG_ROOT, "registry.json");
const SKILLS_DIR = join(PKG_ROOT, "skills");

const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));

/** 스킬 디렉터리의 모든 파일 내용으로 안정적 해시 계산 */
function hashSkillDir(id) {
  const dir = join(SKILLS_DIR, id);
  if (!existsSync(dir)) return null;
  const files = [];
  (function walk(d) {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else files.push({ rel: p.slice(dir.length + 1), content: readFileSync(p, "utf8") });
    }
  })(dir);
  if (!files.some((f) => f.rel === "SKILL.md")) return null;
  const h = createHash("sha256");
  for (const f of files.sort((a, b) => a.rel.localeCompare(b.rel))) {
    h.update(`${f.rel}\0${f.content}\0`);
  }
  return h.digest("hex").slice(0, 16);
}

function skillMdHash(id) {
  const p = join(SKILLS_DIR, id, "SKILL.md");
  if (!existsSync(p)) return null;
  return createHash("sha256").update(readFileSync(p, "utf8")).digest("hex").slice(0, 16);
}

const normalizeId = (id) => id.replace(/-\d+$/, "").toLowerCase();

/** 대표 선정: curated > 접미사 없음 > 파일 많음 > 최신 버전 > 짧은 id */
function pickRepresentative(group) {
  return [...group].sort((a, b) => {
    const cur = (s) => (s.entry.source === "curated" ? 0 : 1);
    const suf = (s) => (/-\d+$/.test(s.entry.id) ? 1 : 0);
    const files = (s) => -s.entry.files.length;
    const ver = (s) => -s.entry.version.split(".").reduce((acc, n) => acc * 1000 + Number(n), 0);
    return cur(a) - cur(b) || suf(a) - suf(b) || files(a) - files(b) || ver(a) - ver(b) || a.entry.id.length - b.entry.id.length || a.entry.id.localeCompare(b.entry.id);
  })[0];
}

const groups = new Map(); // key → entries
const add = (key, item) => {
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(item);
};

const items = registry.skills.map((entry) => ({
  entry,
  hash: hashSkillDir(entry.id),
  mdHash: skillMdHash(entry.id),
}));

// 패스 A: 전체 내용 해시
for (const it of items) {
  if (it.hash) add(`content:${it.hash}`, it);
}
// 패스 B: 같은 레포 + 같은 정규화 이름 → 내용이 조금 달라도(업스트림 업데이트) 중복 처리
for (const it of items) {
  if (it.mdHash) {
    add(`repo:${it.entry.repoUrl}#${normalizeId(it.entry.id)}`, it);
  }
}

const removeIds = new Map(); // id → reason
const merged = [];

for (const [key, group] of groups) {
  if (group.length < 2) continue;
  const keep = pickRepresentative(group);
  for (const it of group) {
    if (it.entry.id === keep.entry.id) continue;
    if (removeIds.has(it.entry.id)) continue;
    removeIds.set(it.entry.id, `${key} → ${keep.entry.id}`);
  }
}

for (const [id, reason] of removeIds) {
  const dir = join(SKILLS_DIR, id);
  if (existsSync(dir)) rmSync(dir, { recursive: true });
  console.log(`중복 제거: ${id}  (${reason})`);
}

registry.skills = registry.skills.filter((s) => !removeIds.has(s.id));
registry.updatedAt = new Date().toISOString();
writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2) + "\n");

console.log(`\n완료: ${removeIds.size}개 제거, ${registry.skills.length}개 남음`);
void merged;
