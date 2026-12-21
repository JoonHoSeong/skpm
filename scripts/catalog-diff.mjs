import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

function readArg(flag, fallback = "") {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

function cleanDesc(text) {
  if (!text) return "";
  return String(text).replace(/\s+/g, " ").trim().slice(0, 140);
}

function readJsonAtRef(ref, relPath) {
  try {
    const raw = execFileSync("git", ["show", `${ref}:${relPath}`], {
      encoding: "utf8",
      maxBuffer: 50 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function readJsonWorking(relPath) {
  if (!existsSync(relPath)) return null;
  try {
    return JSON.parse(readFileSync(relPath, "utf8"));
  } catch {
    return null;
  }
}

function catalogItems(data) {
  const items = Array.isArray(data?.items) ? data.items : [];
  return items.map((x) => ({
    key: `${x.source}:${x.kind}:${x.id}`,
    source: String(x.source ?? ""),
    kind: String(x.kind ?? ""),
    id: String(x.id ?? ""),
    description: cleanDesc(x.description),
  }));
}

function legacySkills(data) {
  const skills = Array.isArray(data?.skills) ? data.skills : Array.isArray(data) ? data : [];
  return skills
    .map((x) => ({
      id: String(x.id ?? ""),
      description: cleanDesc(x.descriptionKo || x.description),
    }))
    .filter((x) => x.id);
}

const baseRef = readArg("--base", "HEAD");
const outPath = readArg("--out", "");

const prevCatalog = catalogItems(readJsonAtRef(baseRef, "packages/registry/catalog.json"));
const nextCatalog = catalogItems(readJsonWorking("packages/registry/catalog.json"));
const prevCatalogKeys = new Set(prevCatalog.map((x) => x.key));
const nextCatalogKeys = new Set(nextCatalog.map((x) => x.key));
const catalogAdded = nextCatalog.filter((x) => !prevCatalogKeys.has(x.key));
const catalogRemoved = prevCatalog.filter((x) => !nextCatalogKeys.has(x.key));

const prevLegacy = legacySkills(readJsonAtRef(baseRef, "packages/registry/registry.json"));
const nextLegacy = legacySkills(readJsonWorking("packages/registry/registry.json"));
const prevLegacyKeys = new Set(prevLegacy.map((x) => x.id));
const nextLegacyKeys = new Set(nextLegacy.map((x) => x.id));
const legacyAdded = nextLegacy.filter((x) => !prevLegacyKeys.has(x.id));
const legacyRemoved = prevLegacy.filter((x) => !nextLegacyKeys.has(x.id));

const kindDelta = new Map();
for (const item of catalogAdded) {
  const d = kindDelta.get(item.kind) ?? { add: 0, rem: 0 };
  d.add += 1;
  kindDelta.set(item.kind, d);
}
for (const item of catalogRemoved) {
  const d = kindDelta.get(item.kind) ?? { add: 0, rem: 0 };
  d.rem += 1;
  kindDelta.set(item.kind, d);
}
const kindSummary = [...kindDelta.entries()]
  .sort((a, b) => a[0].localeCompare(b[0]))
  .map(([kind, d]) => `${kind} +${d.add}/-${d.rem}`)
  .join(", ");

const lines = [
  `• *통합 카탈로그 (` + "`catalog.json`" + `)*: ${nextCatalog.length.toLocaleString()}개 (+${catalogAdded.length} / -${catalogRemoved.length})${kindSummary ? ` — ${kindSummary}` : ""}`,
  `• *레거시 스킬 (` + "`registry.json`" + `)*: ${nextLegacy.length.toLocaleString()}개 (+${legacyAdded.length} / -${legacyRemoved.length})`,
];

const hasChanges =
  catalogAdded.length > 0 ||
  catalogRemoved.length > 0 ||
  legacyAdded.length > 0 ||
  legacyRemoved.length > 0;

if (!hasChanges) {
  lines.push("• 변경된 패키지 없음");
}

function formatCatalogItem(item) {
  return item.description
    ? `- \`${item.source}/${item.kind}\` *${item.id}* — ${item.description}`
    : `- \`${item.source}/${item.kind}\` *${item.id}*`;
}

function formatLegacyItem(item) {
  return item.description ? `- *${item.id}* — ${item.description}` : `- *${item.id}*`;
}

if (catalogAdded.length > 0) {
  lines.push("");
  lines.push(`*➕ 신규 추가 항목 (${catalogAdded.length.toLocaleString()}건):*`);
  for (const item of catalogAdded) lines.push(formatCatalogItem(item));
}

if (catalogRemoved.length > 0) {
  lines.push("");
  lines.push(`*➖ 삭제된 항목 (${catalogRemoved.length.toLocaleString()}건):*`);
  for (const item of catalogRemoved) lines.push(formatCatalogItem(item));
}

if (legacyAdded.length > 0) {
  lines.push("");
  lines.push(`*➕ 신규 레거시 스킬 (${legacyAdded.length.toLocaleString()}건):*`);
  for (const item of legacyAdded) lines.push(formatLegacyItem(item));
}

if (legacyRemoved.length > 0) {
  lines.push("");
  lines.push(`*➖ 삭제된 레거시 스킬 (${legacyRemoved.length.toLocaleString()}건):*`);
  for (const item of legacyRemoved) lines.push(formatLegacyItem(item));
}

const outText = lines.join("\n") + "\n";
if (outPath) {
  writeFileSync(outPath, outText, "utf8");
} else {
  process.stdout.write(outText);
}
