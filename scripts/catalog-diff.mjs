import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

function readArg(flag) {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : "";
}

function readJsonAtHead(relPath) {
  try {
    const raw = execFileSync("git", ["show", `HEAD:${relPath}`], {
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
  }));
}

function legacySkills(data) {
  const skills = Array.isArray(data?.skills) ? data.skills : Array.isArray(data) ? data : [];
  return skills.map((x) => String(x.id ?? "")).filter(Boolean);
}

const prevCatalog = catalogItems(readJsonAtHead("packages/registry/catalog.json"));
const nextCatalog = catalogItems(readJsonWorking("packages/registry/catalog.json"));
const prevCatalogKeys = new Set(prevCatalog.map((x) => x.key));
const nextCatalogKeys = new Set(nextCatalog.map((x) => x.key));
const catalogAdded = nextCatalog.filter((x) => !prevCatalogKeys.has(x.key));
const catalogRemoved = prevCatalog.filter((x) => !nextCatalogKeys.has(x.key)).length;

const prevLegacy = legacySkills(readJsonAtHead("packages/registry/registry.json"));
const nextLegacy = legacySkills(readJsonWorking("packages/registry/registry.json"));
const prevLegacyKeys = new Set(prevLegacy);
const nextLegacyKeys = new Set(nextLegacy);
const legacyAdded = nextLegacy.filter((id) => !prevLegacyKeys.has(id));
const legacyRemoved = prevLegacy.filter((id) => !nextLegacyKeys.has(id)).length;

const lines = [
  `• *통합 카탈로그 (` + "`catalog.json`" + `)*: ${nextCatalog.length.toLocaleString()}개 (+${catalogAdded.length} / -${catalogRemoved})`,
  `• *레거시 스킬 (` + "`registry.json`" + `)*: ${nextLegacy.length.toLocaleString()}개 (+${legacyAdded.length} / -${legacyRemoved})`,
];

if (catalogAdded.length > 0) {
  lines.push("");
  lines.push("*신규 추가 항목 (최대 15건):*");
  for (const item of catalogAdded.slice(0, 15)) {
    lines.push(`- \`${item.source}/${item.kind}\`: ${item.id}`);
  }
  if (catalogAdded.length > 15) {
    lines.push(`_...외 ${(catalogAdded.length - 15).toLocaleString()}건_`);
  }
}

if (legacyAdded.length > 0) {
  lines.push("");
  lines.push(`*신규 레거시 스킬 (최대 10건):* ${legacyAdded.slice(0, 10).join(", ")}${legacyAdded.length > 10 ? ` ...외 ${legacyAdded.length - 10}건` : ""}`);
}

const outText = lines.join("\n") + "\n";
const outPath = readArg("--out");
if (outPath) {
  writeFileSync(outPath, outText, "utf8");
} else {
  process.stdout.write(outText);
}
