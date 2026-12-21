#!/usr/bin/env node
/**
 * 컬렉션 레지스토리에서 수집된 스킬의 이름/설명 복구
 *
 * 문제: 컬렉션 레포(trailofbits/skills, NVIDIA/skills 등)에서 수집 시 개별 스킬의
 *       이름 대신 컬렉션 이름·설명이 전부 들어감 → 카드가 전부 같은 이름으로 보임
 *
 * 수정: 같은 repoUrl + 같은 이름이 여러 개면 컬렉션 폴백으로 판정하고
 *       SKILL.md frontmatter의 name/description 으로 교체 (없으면 id 사용)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const REGISTRY_PATH = join(PKG_ROOT, "registry.json");
const SKILLS_DIR = join(PKG_ROOT, "skills");

const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));

/** frontmatter 파싱 — 단일 줄 + 다중 줄(folded >-, literal |) 지원 */
function parseFrontmatter(md) {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const fm = {};
  const lines = m[1].split("\n");
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^(\w[\w-]*):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    let val = kv[2].trim();
    if (val === ">-" || val === ">" || val === "|-" || val === "|") {
      // 다중 줄 수집
      const buf = [];
      i++;
      while (i < lines.length && /^\s+\S/.test(lines[i])) {
        buf.push(lines[i].trim());
        i++;
      }
      i--;
      val = buf.join(val.startsWith(">") ? " " : "\n");
    }
    val = val.replace(/^["']|["']$/g, "").trim();
    if (val) fm[key] = val;
  }
  return fm;
}

// 컬렉션 폴백 판정: 같은 repoUrl + 같은 이름이 2개 이상
const byRepoName = new Map();
for (const s of registry.skills) {
  const key = `${s.repoUrl}#${s.name.trim().toLowerCase()}`;
  byRepoName.set(key, (byRepoName.get(key) ?? 0) + 1);
}

let fixed = 0;
let noFm = 0;

for (const s of registry.skills) {
  const key = `${s.repoUrl}#${s.name.trim().toLowerCase()}`;
  const isFallback = (byRepoName.get(key) ?? 0) > 1;
  if (!isFallback) continue;

  const mdPath = join(SKILLS_DIR, s.id, "SKILL.md");
  let md = "";
  try {
    md = readFileSync(mdPath, "utf8");
  } catch {
    continue;
  }
  const fm = parseFrontmatter(md);

  // 이름: frontmatter name → id
  const newName = fm.name || s.id;
  // 설명: frontmatter description → 본문 첫 문단 (공백 정리 + 200자 제한)
  let newDesc = s.description;
  if (fm.description) {
    newDesc = fm.description;
  } else {
    const body = md.replace(/^---[\s\S]*?---/, "").trim();
    const para = body
      .split("\n")
      .filter((l) => l.trim() && !l.startsWith("#"))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (para) newDesc = para.slice(0, 200);
  }

  if (newName !== s.name || newDesc !== s.description) {
    if (!fm.name) noFm++;
    s.name = newName;
    if (newDesc !== s.description) {
      delete s.descriptionKo;
      delete s.descriptionJa;
      delete s.descriptionZh;
    }
    s.description = newDesc;
    fixed++;
  }
}

registry.updatedAt = new Date().toISOString();
writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2) + "\n");

console.log(`수정: ${fixed}개 (frontmatter 없어 id 사용: ${noFm}개)`);
