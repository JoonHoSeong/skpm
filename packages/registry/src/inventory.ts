import { Manifest, Published, Feed, keyOf, Version, Kind } from "./contracts";

export type InventoryItem = Manifest;
export type InventoryStatus =
  | "published"  // 현재 stable과 키·버전·digest 일치, 다운로드 검증 통과
  | "ready"      // 필수 검증 통과, 게시 대기
  | "review"     // 권한 확대, 실행 코드, 외부 접속, 모델·도구 제약 변경 등 검토 필요
  | "blocked"    // 라이선스 불명확, 비밀값, 해시 불일치, 원본 손상, 지원 대상 없음 등 해결 필요
  | "failed"     // 재시도 후에도 남은 일시적 오류
  | "excluded";  // 관리자 제외/철회, 명시적 복원 전까지 자동 재게시 안 함

export interface InventoryResult {
  key: string;
  source: string;
  kind: Kind;
  id: string;
  version: string;
  digest: string;
  sourceRevision?: string;
  sourcePath?: string;
  status: InventoryStatus;
  reasonCode: string;
  eligibleTargets: string[];
  attempts: number;
  localOnly: boolean;
  remoteOnly: boolean;
  digestMatch: boolean;
  versionMatch: boolean;
}

export interface InventorySummary {
  total: number;
  unique: number;
  duplicates: number;
  byStatus: Record<InventoryStatus, number>;
  bySource: Record<string, Record<string, number>>;
  localOnlyCount: number;
  remoteOnlyCount: number;
  digestMatchCount: number;
  versionMatchCount: number;
  conflicts: Array<{ key: string; sources: string[] }>;
}

const STATUS_PRIORITY: Record<InventoryStatus, number> = {
  published: 0,
  ready: 1,
  review: 2,
  blocked: 3,
  failed: 4,
  excluded: 5,
};

function classifyItem(
  local: Manifest | undefined,
  remote: Published | undefined
): Omit<InventoryResult, "key" | "source" | "kind" | "id" | "version" | "digest" | "sourceRevision" | "sourcePath" | "eligibleTargets" | "attempts"> {
  if (!local && !remote) {
    return { status: "failed", reasonCode: "MISSING_BOTH", localOnly: false, remoteOnly: false, digestMatch: false, versionMatch: false };
  }
  if (local && !remote) {
    return { status: "ready", reasonCode: "LOCAL_ONLY", localOnly: true, remoteOnly: false, digestMatch: false, versionMatch: false };
  }
  if (!local && remote) {
    return { status: "excluded", reasonCode: "REMOTE_ONLY", localOnly: false, remoteOnly: true, digestMatch: false, versionMatch: false };
  }
  // Both exist
  const l = local!;
  const r = remote!;
  const digestMatch = l.digest === r.digest;
  const versionMatch = l.version === r.version;
  
  if (digestMatch && versionMatch) {
    return { status: "published", reasonCode: "EXACT_MATCH", localOnly: false, remoteOnly: false, digestMatch: true, versionMatch: true };
  }
  if (versionMatch && !digestMatch) {
    return { status: "review", reasonCode: "DIGEST_MISMATCH", localOnly: false, remoteOnly: false, digestMatch: false, versionMatch: true };
  }
  // Version differs - could be upgrade or conflict
  return { status: "review", reasonCode: "VERSION_DIFF", localOnly: false, remoteOnly: false, digestMatch: false, versionMatch: false };
}

export function computeInventory(
  localItems: Manifest[],
  remoteFeed: Feed
): { results: InventoryResult[]; summary: InventorySummary } {
  const localByKey = new Map<string, Manifest>();
  const localDuplicates: string[] = [];
  
  for (const item of localItems) {
    const k = keyOf(item);
    if (localByKey.has(k)) {
      localDuplicates.push(k);
    } else {
      localByKey.set(k, item);
    }
  }

  const stableReleases = remoteFeed.releases.filter(r => r.channel === "stable");
  const remoteByKey = new Map<string, Published>();
  for (const rel of stableReleases) {
    remoteByKey.set(keyOf(rel), rel);
  }

  const allKeys = new Set([...localByKey.keys(), ...remoteByKey.keys()]);
  const results: InventoryResult[] = [];
  const conflicts: Array<{ key: string; sources: string[] }> = [];
  const byStatus: Record<InventoryStatus, number> = {
    published: 0, ready: 0, review: 0, blocked: 0, failed: 0, excluded: 0
  };
  const bySource: Record<string, Record<string, number>> = {};

  for (const key of allKeys) {
    const [source, kind, id] = key.split(":");
    const local = localByKey.get(key);
    const remote = remoteByKey.get(key);
    const classification = classifyItem(local, remote);
    
    const manifest = local ?? remote!;
    const result: InventoryResult = {
      key,
      source,
      kind: kind as Kind,
      id,
      version: manifest.version,
      digest: manifest.digest,
      sourceRevision: local?.revision,
      sourcePath: local?.upstream,
      ...classification,
      eligibleTargets: local?.targets ?? remote?.targets ?? [],
      attempts: 1,
    };
    
    results.push(result);
    byStatus[result.status]++;
    
    bySource[source] ??= {};
    bySource[source][kind] = (bySource[source][kind] ?? 0) + 1;
  }

  // Find conflicts (same id, different sources)
  const idToKeys = new Map<string, string[]>();
  for (const key of allKeys) {
    const [, kind, id] = key.split(":");
    const compound = `${kind}:${id}`;
    const arr = idToKeys.get(compound) ?? [];
    arr.push(key);
    idToKeys.set(compound, arr);
  }
  for (const [compound, keys] of idToKeys) {
    if (keys.length > 1) {
      conflicts.push({ key: compound, sources: keys.map(k => k.split(":")[0]) });
    }
  }

  const summary: InventorySummary = {
    total: localItems.length,
    unique: localByKey.size,
    duplicates: localDuplicates.length,
    byStatus,
    bySource,
    localOnlyCount: results.filter(r => r.localOnly).length,
    remoteOnlyCount: results.filter(r => r.remoteOnly).length,
    digestMatchCount: results.filter(r => r.digestMatch).length,
    versionMatchCount: results.filter(r => r.versionMatch).length,
    conflicts,
  };

  return { results, summary };
}

export function formatInventoryTable(results: InventoryResult[]): string {
  const header = ["KEY", "STATUS", "REASON", "VERSION", "DIGEST", "TARGETS", "LOCAL", "REMOTE"];
  const rows = results.map(r => [
    r.key,
    r.status.toUpperCase(),
    r.reasonCode,
    r.version,
    r.digest.slice(0, 12) + "...",
    r.eligibleTargets.join(","),
    r.localOnly ? "YES" : "NO",
    r.remoteOnly ? "YES" : "NO",
  ]);
  
  const colWidths = header.map((h, i) => 
    Math.max(h.length, ...rows.map(r => r[i].length))
  );
  
  const formatRow = (cells: string[]) => 
    cells.map((c, i) => c.padEnd(colWidths[i])).join(" | ");
  
  const lines = [
    formatRow(header),
    formatRow(colWidths.map(w => "-".repeat(w))),
    ...rows.map(formatRow),
  ];
  return lines.join("\n");
}

export function printInventorySummary(summary: InventorySummary): string {
  const lines = [
    `=== Inventory Summary ===`,
    `Total input items: ${summary.total}`,
    `Unique keys: ${summary.unique}`,
    `Duplicates: ${summary.duplicates}`,
    ``,
    `Status breakdown:`,
    ...Object.entries(summary.byStatus).map(([s, c]) => `  ${s}: ${c}`),
    ``,
    `Local only: ${summary.localOnlyCount}`,
    `Remote only: ${summary.remoteOnlyCount}`,
    `Digest match: ${summary.digestMatchCount}`,
    `Version match: ${summary.versionMatchCount}`,
    ``,
    `Conflicts (same id, different sources): ${summary.conflicts.length}`,
    ...summary.conflicts.map(c => `  ${c.key} -> ${c.sources.join(", ")}`),
    ``,
    `By source:`,
    ...Object.entries(summary.bySource).flatMap(([src, kinds]) => 
      Object.entries(kinds).map(([kind, count]) => `  ${src}:${kind} = ${count}`)
    ),
  ];
  return lines.join("\n");
}