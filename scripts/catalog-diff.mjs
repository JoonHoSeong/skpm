import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

function readArg(flag, fallback = "") {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

function cleanText(text, maxLen = 160) {
  if (!text) return "";
  const cleaned = String(text).replace(/\s+/g, " ").trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen - 1) + "…" : cleaned;
}

function cleanCell(text, maxLen = 80) {
  if (!text) return "";
  const cleaned = String(text).replace(/\|/g, "/").replace(/\s+/g, " ").trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen - 1) + "…" : cleaned;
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
    version: String(x.version ?? ""),
    revision: String(x.revision ?? ""),
    description: cleanText(x.description, 160),
  }));
}

function legacySkills(data) {
  const skills = Array.isArray(data?.skills) ? data.skills : Array.isArray(data) ? data : [];
  return skills
    .map((x) => ({
      id: String(x.id ?? ""),
      source: String(x.source ?? ""),
      version: String(x.version ?? ""),
      contentHash: String(x.contentHash ?? ""),
      description: cleanText(x.descriptionKo || x.description, 160),
    }))
    .filter((x) => x.id);
}

function describeUpdate(prev, next, hashField) {
  const tags = [];
  if (prev.version !== next.version) tags.push(`v${prev.version || "?"}→v${next.version || "?"}`);
  if (prev[hashField] !== next[hashField]) tags.push("내용 변경");
  else if (prev.description !== next.description) tags.push("설명 변경");
  return tags.length > 0 ? `[${tags.join(", ")}] ` : "";
}

function diffByKey(prevList, nextList, keyFn, hashField) {
  const prevMap = new Map(prevList.map((x) => [keyFn(x), x]));
  const nextMap = new Map(nextList.map((x) => [keyFn(x), x]));
  const added = [];
  const updated = [];
  const removed = [];

  for (const [k, next] of nextMap) {
    const prev = prevMap.get(k);
    if (!prev) {
      added.push(next);
    } else if (
      prev.version !== next.version ||
      prev[hashField] !== next[hashField] ||
      prev.description !== next.description
    ) {
      updated.push({ ...next, changeTag: describeUpdate(prev, next, hashField) });
    }
  }
  for (const [k, prev] of prevMap) {
    if (!nextMap.has(k)) removed.push(prev);
  }
  return { added, updated, removed };
}

function formatTable(rows, columns) {
  const widths = columns.map((c, i) => {
    let w = c.label.length;
    for (const r of rows) {
      if (r[i].length > w) w = r[i].length;
    }
    return Math.min(w, c.max);
  });
  const pad = (s, w) => s + " ".repeat(Math.max(0, w - s.length));
  const header = columns.map((c, i) => pad(c.label, widths[i])).join(" | ");
  const sep = widths.map((w) => "-".repeat(w)).join("-+-");
  const body = rows.map((r) => r.map((cell, i) => pad(cleanCell(cell, widths[i]), widths[i])).join(" | "));
  return ["```", header, sep, ...body, "```"].join("\n");
}

const baseRef = readArg("--base", "HEAD");
const outPath = readArg("--out", "");
const jsonOutPath = readArg("--json-out", "");

const prevCatalog = catalogItems(readJsonAtRef(baseRef, "packages/registry/catalog.json"));
const nextCatalog = catalogItems(readJsonWorking("packages/registry/catalog.json"));
const catDiff = diffByKey(prevCatalog, nextCatalog, (x) => x.key, "revision");

const prevLegacy = legacySkills(readJsonAtRef(baseRef, "packages/registry/registry.json"));
const nextLegacy = legacySkills(readJsonWorking("packages/registry/registry.json"));
const legDiff = diffByKey(prevLegacy, nextLegacy, (x) => x.id, "contentHash");

const kindDelta = new Map();
for (const item of catDiff.added) {
  const d = kindDelta.get(item.kind) ?? { add: 0, upd: 0, rem: 0 };
  d.add += 1;
  kindDelta.set(item.kind, d);
}
for (const item of catDiff.updated) {
  const d = kindDelta.get(item.kind) ?? { add: 0, upd: 0, rem: 0 };
  d.upd += 1;
  kindDelta.set(item.kind, d);
}
for (const item of catDiff.removed) {
  const d = kindDelta.get(item.kind) ?? { add: 0, upd: 0, rem: 0 };
  d.rem += 1;
  kindDelta.set(item.kind, d);
}
const kindSummary = [...kindDelta.entries()]
  .sort((a, b) => a[0].localeCompare(b[0]))
  .map(([kind, d]) => `${kind} +${d.add}/~${d.upd}/-${d.rem}`)
  .join(", ");

const summaryLines = [
  `• *통합 카탈로그 (` + "`catalog.json`" + `)*: ${nextCatalog.length.toLocaleString()}개 (+${catDiff.added.length} / ~${catDiff.updated.length} / -${catDiff.removed.length})${kindSummary ? ` — ${kindSummary}` : ""}`,
  `• *레거시 스킬 (` + "`registry.json`" + `)*: ${nextLegacy.length.toLocaleString()}개 (+${legDiff.added.length} / ~${legDiff.updated.length} / -${legDiff.removed.length})`,
];

const hasCatChanges = catDiff.added.length + catDiff.updated.length + catDiff.removed.length > 0;
const hasLegChanges = legDiff.added.length + legDiff.updated.length + legDiff.removed.length > 0;

if (!hasCatChanges && !hasLegChanges) {
  summaryLines.push("• 변경된 패키지 없음");
}

const tables = [];
const lines = [...summaryLines];

if (hasCatChanges) {
  const rawRows = [
    ...catDiff.added.map((x) => ["➕ 추가", `${x.source}/${x.kind}`, x.id, x.description]),
    ...catDiff.updated.map((x) => ["🔄 수정", `${x.source}/${x.kind}`, x.id, `${x.changeTag}${x.description}`]),
    ...catDiff.removed.map((x) => ["➖ 삭제", `${x.source}/${x.kind}`, x.id, x.description]),
  ];
  const title = `📦 통합 카탈로그 변경 내역 (${rawRows.length.toLocaleString()}건)`;
  tables.push({
    title,
    headers: ["구분", "출처/유형", "이름", "설명"],
    rows: rawRows,
  });
  const textRows = rawRows.map((r) => [r[0].replace(/^[^\s]+\s+/, ""), r[1], r[2], r[3]]);
  lines.push("");
  lines.push(`*${title}:*`);
  lines.push(
    formatTable(textRows, [
      { label: "구분", max: 4 },
      { label: "출처/유형", max: 28 },
      { label: "이름", max: 26 },
      { label: "설명", max: 80 },
    ])
  );
}

if (hasLegChanges) {
  const rawRows = [
    ...legDiff.added.map((x) => ["➕ 추가", x.source, x.id, x.description]),
    ...legDiff.updated.map((x) => ["🔄 수정", x.source, x.id, `${x.changeTag}${x.description}`]),
    ...legDiff.removed.map((x) => ["➖ 삭제", x.source, x.id, x.description]),
  ];
  const title = `📚 레거시 스킬 변경 내역 (${rawRows.length.toLocaleString()}건)`;
  tables.push({
    title,
    headers: ["구분", "출처", "이름", "설명"],
    rows: rawRows,
  });
  const textRows = rawRows.map((r) => [r[0].replace(/^[^\s]+\s+/, ""), r[1], r[2], r[3]]);
  lines.push("");
  lines.push(`*${title}:*`);
  lines.push(
    formatTable(textRows, [
      { label: "구분", max: 4 },
      { label: "출처", max: 24 },
      { label: "이름", max: 26 },
      { label: "설명", max: 80 },
    ])
  );
}

if (jsonOutPath) {
  writeFileSync(jsonOutPath, JSON.stringify({ summaryLines, tables }, null, 2) + "\n", "utf8");
}

const outText = lines.join("\n") + "\n";
if (outPath) {
  writeFileSync(outPath, outText, "utf8");
} else {
  process.stdout.write(outText);
}
