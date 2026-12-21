#!/usr/bin/env node
/**
 * skpm 레지스트리 업스트림 수집기
 *
 *   B (primary): awesome-list README 파싱 → 스킬/컬렉션 링크 추출
 *   A (backup) : github-repo 트리 스캔 → SKILL.md 디렉터리 탐색
 *
 * 각 소스에서 후보를 모으고 → 파일을 받아 → 기존 엔트리와 해시 비교 →
 * 내용이 변하면 버전을 bump 한 뒤 registry.json + skills/ 에 기록한다.
 *
 * 사용법:
 *   node scripts/sync-upstream.mjs [--max 12] [--dry-run]
 *
 * 환경변수:
 *   GITHUB_TOKEN  — API 레이트리한트 완화 (선택)
 */
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  existsSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname, relative, extname } from "node:path";
import { fileURLToPath } from "node:url";

// --- .env 자동 로딩 (cwd 및 상위 디렉터리 탐색; pnpm 이 하위 패키지에서 실행해도 동작) ---
(function loadDotEnv() {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const p = join(dir, ".env");
    if (existsSync(p)) {
      for (const line of readFileSync(p, "utf8").split("\n")) {
        const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
        if (m && !(m[1] in process.env) && m[2] !== "") {
          process.env[m[1]] = m[2].replace(/^"|"$/g, "");
        }
      }
      return;
    }
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
})();

const PKG_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const REGISTRY_PATH = join(PKG_ROOT, "registry.json");
const SOURCES_PATH = join(PKG_ROOT, "sources.json");
const SKILLS_DIR = join(PKG_ROOT, "skills");

const GH_API = "https://api.github.com";
const GH_RAW = "https://raw.githubusercontent.com";
const ghHeaders = {
  Accept: "application/vnd.github+json",
  "User-Agent": "skpm-registry-sync",
  ...(process.env.GITHUB_TOKEN
    ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
    : {}),
};

// ---------------------------------------------------------------
// 설정/인자
// ---------------------------------------------------------------
const args = process.argv.slice(2);
const argOf = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : fallback;
};
const DRY_RUN = args.includes("--dry-run");
const config = JSON.parse(readFileSync(SOURCES_PATH, "utf8"));
const D = config.defaults;
const MAX_PER_RUN = Number(argOf("--max", D.maxPerRun));

// ---------------------------------------------------------------
// GitHub 유틸
// ---------------------------------------------------------------
let apiCalls = 0;

async function gh(path) {
  apiCalls++;
  const res = await fetch(`${GH_API}${path}`, { headers: ghHeaders });
  if (!res.ok) {
    throw new Error(`GitHub API ${res.status}: ${path}`);
  }
  return res.json();
}

async function ghRaw(repo, branch, filePath) {
  const res = await fetch(`${GH_RAW}/${repo}/${branch}/${filePath}`, {
    headers: { "User-Agent": "skpm-registry-sync" },
  });
  if (!res.ok) throw new Error(`raw ${res.status}: ${repo}/${filePath}`);
  return res.text();
}

/** 트리 1회 호출로 repo 전체 파일 목록 캐시 */
const treeCache = new Map();
async function getTree(repo, branch) {
  const key = `${repo}@${branch}`;
  if (treeCache.has(key)) return treeCache.get(key);
  const data = await gh(`/repos/${repo}/git/trees/${branch}?recursive=1`);
  const blobs = (data.tree ?? [])
    .filter((e) => e.type === "blob")
    .map((e) => ({ path: e.path, size: e.size ?? 0 }));
  treeCache.set(key, blobs);
  return blobs;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------
// 소스 B: awesome-list 파싱
// ---------------------------------------------------------------
/**
 * README 줄을 훑어 { section, name, url, description } 후보를 추출한다.
 *   ### 섹션 → 태그
 *   - **[이름](github-url)** - 설명
 */
function parseAwesomeList(markdown, blocklist) {
  const out = [];
  let section = null;
  // 지원 형식:
  //   - **[이름](url)** - 설명              (travisvn 스타일)
  //   - [이름](url) by [작성자](url) - 설명    (hesreallyhim 스타일)
  //   | [이름](url)** - 설명 | ... |          (VoltAgent 테이블 스타일)
  const re = /^\*{0,2}\[([^\]]+)\]\((https?:\/\/github\.com\/[^)\s]+)\)\*{0,2}(?:\s+by\s+\[[^\]]+\]\([^)]*\))?\s*[-–—:]\s*(.*)$/;

  for (const line of markdown.split("\n")) {
    const h = line.match(/^#{2,3}\s+(.+?)\s*$/);
    if (h) {
      section = h[1].replace(/^[^\w가-힣]+/, "").trim(); // 이모지 제거
      continue;
    }
    if (!section) continue;
    if (blocklist?.some((b) => section.includes(b))) continue;

    // 테이블 행이면 셀 단위로, 아니면 한 줄 통째로
    const isTable = line.trim().startsWith("|");
    const parts = isTable ? line.split("|").slice(1) : [line.replace(/^[-*]\s+/, "")];

    for (const raw of parts) {
      const cell = raw.trim();
      if (!cell) continue;
      const m = cell.match(re);
      if (!m) continue;
      const target = resolveGitHubUrl(m[2]);
      if (!target) continue;
      out.push({
        name: m[1].trim(),
        url: m[2],
        repo: target.repo,
        path: target.path,
        branch: target.branch,
        description: m[3].trim(),
        tags: [slugify(section)],
      });
    }
  }
  return out;
}

/**
 * github URL → { repo, branch, path }
 *  https://github.com/anthropics/skills/tree/main/skills/pdf
 *    → { repo: "anthropics/skills", branch: "main", path: "skills/pdf" }
 *  https://github.com/obra/superpowers → { repo, branch: "main", path: "" }
 */
function resolveGitHubUrl(url) {
  const m = url.match(/^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/]+)((?:\/.*)?))?\/?$/);
  if (!m) return null;
  return {
    repo: `${m[1]}/${m[2]}`,
    branch: m[3] ?? "main",
    path: (m[4] ?? "").replace(/^\//, "").replace(/\/$/, ""),
  };
}

// ---------------------------------------------------------------
// 소스 A: github-repo 트리 스캔
// ---------------------------------------------------------------
/** repo 트리에서 SKILL.md 를 포함한 디렉터리(스킬) 목록을 찾는다 */
async function findSkillDirs(repo, branch) {
  const blobs = await getTree(repo, branch);
  const skillMdPaths = blobs.filter((b) => b.path.endsWith("/SKILL.md") || b.path === "SKILL.md");
  return skillMdPaths.map((b) => ({
    repo,
    branch,
    path: b.path === "SKILL.md" ? "" : dirname(b.path),
  }));
}

// ---------------------------------------------------------------
// 스킬 파일 수집
// ---------------------------------------------------------------
const TEXT_EXTS = new Set([
  ".md", ".txt", ".py", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx",
  ".sh", ".bash", ".zsh", ".json", ".yaml", ".yml", ".toml", ".rb",
  ".go", ".rs", ".sql", ".html", ".css", ".svg", ".xml",
]);

/** 스킬 디렉터리 하나에 해당하는 텍스트 파일들을 raw 로 내려받는다 */
async function fetchSkillFiles(repo, branch, skillPath) {
  const blobs = await getTree(repo, branch);
  const prefix = skillPath ? `${skillPath}/` : "";
  const skillMdPath = `${prefix}SKILL.md`;

  // SKILL.md 는 크더라도(참조 문서가 긴 스킬) 반드시 포함 — 한도를 별도로 늘림
  const candidates = blobs
    .filter((b) => b.path.startsWith(prefix) && b.path !== prefix)
    .filter((b) => TEXT_EXTS.has(extname(b.path).toLowerCase()))
    .filter(
      (b) =>
        b.size <=
        (b.path === skillMdPath ? 300 : D.maxFileKB) * 1024
    );

  const skillMd = candidates.find((b) => b.path === skillMdPath);
  if (!skillMd) return null;

  // SKILL.md 를 항상 포함하고, 나머지는 경로순으로 한도 채우기
  const rest = candidates
    .filter((b) => b !== skillMd)
    .sort((a, b) => a.path.localeCompare(b.path))
    .slice(0, D.maxFilesPerSkill - 1);
  const files = [skillMd, ...rest].sort((a, b) =>
    a.path.localeCompare(b.path)
  );

  // 병렬 다운로드 (동시 10개) — raw 요청은 레이트리한트가 없어 안전
  const results = await mapLimit(files, 10, async (f) => {
    try {
      const content = await ghRaw(repo, branch, f.path);
      return { rel: relative(prefix, f.path) || "SKILL.md", content };
    } catch {
      return null; // 개별 파일 실패는 무시
    }
  });
  const out = results.filter(Boolean);
  return out.length > 0 ? out : null;
}

/** 간단한 동시성 제한 map */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// ---------------------------------------------------------------
// 정규화/버전 관리
// ---------------------------------------------------------------
function slugify(s) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "skill";
}

/** YAML frontmatter 파싱 (name/description 만) */
function parseFrontmatter(md) {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const fm = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^(\w[\w-]*):\s*(.*)$/);
    if (kv) fm[kv[1]] = kv[2].replace(/^["']|["']$/g, "").trim();
  }
  return fm;
}

function contentHashOf(files) {
  const h = createHash("sha256");
  for (const f of [...files].sort((a, b) => a.rel.localeCompare(b.rel))) {
    h.update(`${f.rel}\0${f.content}\0`);
  }
  return h.digest("hex").slice(0, 16);
}

function bumpVersion(v, { filesChanged, contentChanged }) {
  let [maj, min, pat] = v.split(".").map(Number);
  if (filesChanged) min++;
  else if (contentChanged) pat++;
  else return v;
  return `${maj}.${min}.${pat}`;
}

function extractDescription(md) {
  // frontmatter 제거 후 첫 비어 있지 않은 문단
  const body = md.replace(/^---[\s\S]*?---/, "").trim();
  const para = body
    .split("\n")
    .filter((l) => l.trim() && !l.startsWith("#"))
    .join(" ")
    .trim();
  return para.slice(0, 200) || "No description";
}

// ---------------------------------------------------------------
// 메인
// ---------------------------------------------------------------
async function main() {
  const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));
  const existingByKey = new Map(); // `${repo}#${path}` → skill entry
  const usedIds = new Set(registry.skills.map((s) => s.id));
  for (const s of registry.skills) {
    if (s.sourcePath !== undefined) {
      existingByKey.set(`${s.repoUrl.replace(/^https?:\/\/github\.com\//, "")}#${s.sourcePath}`, s);
    }
  }

  /** 후보 → 실제 설치 파일/엔트리로 확정된 결과 */
  const report = { added: [], updated: [], unchanged: [], skipped: [] };
  let processed = 0;

  async function processCandidate(cand) {
    if (processed >= MAX_PER_RUN) {
      report.skipped.push(`${cand.repo}/${cand.path} (run 한도)`);
      return;
    }

    // 컬렉션(루트/서브디렉터리에 SKILL.md 없는 경우)이면 하위 스킬로 확장
    if (cand.expand) {
      const dirs = (await findSkillDirs(cand.repo, cand.branch)).filter(
        (d) => d.path
      );
      for (const d of dirs.slice(0, D.maxExpandPerCollection)) {
        await processCandidate({ ...cand, ...d, expand: false });
      }
      return;
    }

    // 테스트 픽스처/예제 폴더 제외
    if (/(^|\/)(tests?|fixtures?|examples?|__tests__)\//.test(cand.path)) {
      return;
    }

    const key = `${cand.repo}#${cand.path}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    let files;
    try {
      files = await fetchSkillFiles(cand.repo, cand.branch, cand.path);
    } catch (e) {
      report.skipped.push(`${key} (${e.message})`);
      return;
    }

    // SKILL.md 가 없으면 그 경로 하위의 스킬 디렉터리로 확장 재시도
    if (!files && !cand.expandTried) {
      const dirs = (await findSkillDirs(cand.repo, cand.branch)).filter(
        (d) => d.path && (cand.path ? d.path.startsWith(`${cand.path}/`) : true)
      );
      if (dirs.length > 0) {
        for (const d of dirs.slice(0, D.maxExpandPerCollection)) {
          await processCandidate({ ...cand, ...d, expandTried: true });
        }
        return;
      }
    }
    if (!files) {
      report.skipped.push(`${key} (SKILL.md 없음/텍스트 파일 없음)`);
      return;
    }

    processed++;
    const hash = contentHashOf(files);
    const existing = existingByKey.get(key);

    if (existing && existing.contentHash === hash) {
      report.unchanged.push(existing.id);
      return;
    }

    const fm = parseFrontmatter(files[0]?.content ?? "");
    const baseSlug = slugify(
      cand.path ? cand.path.split("/").pop() : cand.repo.split("/")[1]
    );
    const id = existing?.id ?? uniqueId(baseSlug);
    const oldFiles = new Set(existing?.files ?? []);
    const newFiles = new Set(files.map((f) => f.rel));
    const filesChanged =
      !existing ||
      oldFiles.size !== newFiles.size ||
      [...newFiles].some((f) => !oldFiles.has(f));

    const entry = {
      id,
      name: (existing?.name || fm.name || cand.name || baseSlug).trim() || baseSlug,
      description:
        (existing?.description || cand.description || fm.description || extractDescription(files[0].content)).trim() ||
        extractDescription(files[0].content),
      descriptionKo: existing?.descriptionKo,
      descriptionJa: existing?.descriptionJa,
      descriptionZh: existing?.descriptionZh,
      longDescription: existing?.longDescription,
      tags: existing?.tags ?? [...new Set([...(cand.tags ?? []), "community"])],
      author: cand.repo.split("/")[0],
      repoUrl: `https://github.com/${cand.repo}`,
      files: files.map((f) => f.rel),
      targets: existing?.targets ?? D.defaultTargets,
      version: existing
        ? bumpVersion(existing.version, { filesChanged, contentChanged: true })
        : "0.1.0",
      source: cand.sourceId,
      sourcePath: cand.path,
      sourceBranch: cand.branch,
      contentHash: hash,
      updatedAt: new Date().toISOString(),
    };

    if (DRY_RUN) {
      (existing ? report.updated : report.added).push(
        `${id} v${entry.version} (${files.length} files)`
      );
      return;
    }

    // 파일 기록 + 오래된 파일 정리
    const dir = join(SKILLS_DIR, id);
    for (const f of files) {
      const p = join(dir, f.rel);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, f.content);
    }
    for (const old of oldFiles) {
      if (!newFiles.has(old)) {
        const p = join(dir, old);
        if (existsSync(p)) rmSync(p);
      }
    }

    if (existing) {
      const idx = registry.skills.findIndex((s) => s.id === existing.id);
      registry.skills[idx] = entry;
      report.updated.push(`${id} → v${entry.version}`);
    } else {
      registry.skills.push(entry);
      report.added.push(`${id} v${entry.version}`);
    }
  }

  const seenKeys = new Set();
  function uniqueId(base) {
    let id = base;
    let n = 2;
    while (usedIds.has(id)) id = `${base}-${n++}`;
    usedIds.add(id);
    return id;
  }

  // 소스 순회 (primary → backup)
  const candidates = [];
  for (const source of config.sources.filter((s) => s.priority === "primary")) {
    if (source.type === "awesome-list") {
      try {
        const md = await ghRaw(source.repo, source.branch, source.readme);
        const found = parseAwesomeList(md, source.sectionBlocklist);
        candidates.push(
          ...found.map((c) => ({
            ...c,
            sourceId: source.id,
          }))
        );
        console.log(`✓ [${source.id}] awesome-list 후보 ${found.length}개`);
      } catch (e) {
        console.warn(`⚠ [${source.id}] 소스 실패, 건너뜀: ${e.message}`);
      }
    }
  }
  for (const source of config.sources.filter((s) => s.priority === "backup")) {
    if (source.type === "github-repo") {
      try {
        const dirs = await findSkillDirs(source.repo, source.branch);
        candidates.push(
          ...dirs.map((d) => ({
            ...d,
            sourceId: source.id,
            tags: [source.tag ?? "community"],
          }))
        );
        console.log(`✓ [${source.id}] 트리 스캔 후보 ${dirs.length}개`);
      } catch (e) {
        console.warn(`⚠ [${source.id}] 소스 실패, 건너뜀: ${e.message}`);
      }
    }
  }

  for (const cand of candidates) {
    await processCandidate(cand);
  }

  registry.updatedAt = new Date().toISOString();
  // curated 먼저, 이후 id 순 정렬
  registry.skills.sort(
    (a, b) =>
      (a.source === "curated" ? 0 : 1) - (b.source === "curated" ? 0 : 1) ||
      a.id.localeCompare(b.id)
  );

  if (!DRY_RUN) {
    writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2) + "\n");
  }

  console.log(`\n── sync 결과 ─────────────────────────`);
  console.log(`  추가: ${report.added.length}   갱신: ${report.updated.length}   무변경: ${report.unchanged.length}   건너뜀: ${report.skipped.length}`);
  if (report.added.length) console.log(`  + ${report.added.join("\n  + ")}`);
  if (report.updated.length) console.log(`  ~ ${report.updated.join("\n  ~ ")}`);
  if (report.skipped.length) console.log(`  - ${report.skipped.join("\n  - ")}`);
  console.log(`  API 호출: ${apiCalls}회`);
}

main().catch((e) => {
  console.error(`✗ sync 실패: ${e.message}`);
  process.exit(1);
});
