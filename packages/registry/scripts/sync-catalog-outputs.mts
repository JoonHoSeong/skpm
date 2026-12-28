#!/usr/bin/env node
/**
 * sync-catalog-outputs.mts — 웹/CLI 카탈로그 정합성 동기화 및 검증
 *
 * 사용법:
 *   tsx scripts/sync-catalog-outputs.mts          # packages/registry/catalog.json -> apps/web/public/catalog.json 원자적 복사 후 검증
 *   tsx scripts/sync-catalog-outputs.mts --check  # 두 파일 비교, 차이 1건이라도 있으면 exit 1
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface CatalogEntry {
  source: string;
  kind: string;
  id: string;
  version: string;
  digest: string;
}

export interface CatalogFile {
  schemaVersion: number;
  updatedAt?: string;
  items: CatalogEntry[];
}

export interface CatalogParityReport {
  ok: boolean;
  primaryCount: number;
  secondaryCount: number;
  duplicateInPrimary: string[];
  duplicateInSecondary: string[];
  missingInSecondary: string[];
  missingInPrimary: string[];
  mismatches: Array<{
    key: string;
    primaryVersion: string;
    secondaryVersion: string;
    primaryDigest: string;
    secondaryDigest: string;
  }>;
}

function keyOfEntry(entry: CatalogEntry): string {
  return `${entry.source}:${entry.kind}:${entry.id}`;
}

export function compareCatalogs(primary: CatalogFile, secondary: CatalogFile): CatalogParityReport {
  const primaryMap = new Map<string, CatalogEntry>();
  const secondaryMap = new Map<string, CatalogEntry>();
  const duplicateInPrimary: string[] = [];
  const duplicateInSecondary: string[] = [];

  for (const item of primary.items) {
    const key = keyOfEntry(item);
    if (primaryMap.has(key)) duplicateInPrimary.push(key);
    else primaryMap.set(key, item);
  }
  for (const item of secondary.items) {
    const key = keyOfEntry(item);
    if (secondaryMap.has(key)) duplicateInSecondary.push(key);
    else secondaryMap.set(key, item);
  }

  const missingInSecondary: string[] = [];
  const missingInPrimary: string[] = [];
  const mismatches: CatalogParityReport["mismatches"] = [];

  for (const [key, p] of primaryMap) {
    const s = secondaryMap.get(key);
    if (!s) {
      missingInSecondary.push(key);
      continue;
    }
    if (p.version !== s.version || p.digest !== s.digest) {
      mismatches.push({
        key,
        primaryVersion: p.version,
        secondaryVersion: s.version,
        primaryDigest: p.digest,
        secondaryDigest: s.digest,
      });
    }
  }
  for (const key of secondaryMap.keys()) {
    if (!primaryMap.has(key)) missingInPrimary.push(key);
  }

  const ok =
    duplicateInPrimary.length === 0 &&
    duplicateInSecondary.length === 0 &&
    missingInSecondary.length === 0 &&
    missingInPrimary.length === 0 &&
    mismatches.length === 0;

  return {
    ok,
    primaryCount: primary.items.length,
    secondaryCount: secondary.items.length,
    duplicateInPrimary,
    duplicateInSecondary,
    missingInSecondary,
    missingInPrimary,
    mismatches,
  };
}

function loadCatalog(path: string): CatalogFile {
  if (!existsSync(path)) {
    throw new Error(`Catalog file not found: ${path}`);
  }
  const parsed = JSON.parse(readFileSync(path, "utf8")) as CatalogFile;
  if (!parsed || !Array.isArray(parsed.items)) {
    throw new Error(`Invalid catalog format: ${path}`);
  }
  return parsed;
}

function atomicCopy(src: string, dest: string) {
  mkdirSync(dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.tmp`;
  writeFileSync(tmp, readFileSync(src));
  renameSync(tmp, dest);
}

function formatReport(report: CatalogParityReport): string {
  const lines = [
    `primary=${report.primaryCount}, secondary=${report.secondaryCount}`,
    `dupPrimary=${report.duplicateInPrimary.length}, dupSecondary=${report.duplicateInSecondary.length}`,
    `missingInSecondary=${report.missingInSecondary.length}, missingInPrimary=${report.missingInPrimary.length}`,
    `mismatches=${report.mismatches.length}`,
  ];
  if (report.mismatches.length > 0) {
    for (const m of report.mismatches.slice(0, 10)) {
      lines.push(
        `  - ${m.key}: v${m.primaryVersion} (${m.primaryDigest.slice(0, 12)}) vs v${m.secondaryVersion} (${m.secondaryDigest.slice(0, 12)})`,
      );
    }
    if (report.mismatches.length > 10) {
      lines.push(`  ...and ${report.mismatches.length - 10} more`);
    }
  }
  return lines.join("\n");
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  return Boolean(entry && resolve(entry) === fileURLToPath(import.meta.url));
}

if (isMainModule()) {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(__dirname, "..", "..", "..");
  const primaryPath = join(repoRoot, "packages", "registry", "catalog.json");
  const secondaryPath = join(repoRoot, "apps", "web", "public", "catalog.json");
  const checkOnly = process.argv.includes("--check");

  try {
    if (!checkOnly) {
      atomicCopy(primaryPath, secondaryPath);
      console.log(`Synced ${primaryPath} -> ${secondaryPath}`);
    }
    const report = compareCatalogs(loadCatalog(primaryPath), loadCatalog(secondaryPath));
    console.log(formatReport(report));
    if (!report.ok) {
      console.error("Catalog parity check failed.");
      process.exit(1);
    }
    console.log("Catalog parity check passed (0 differences).");
  } catch (err) {
    console.error("Catalog parity error:", err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
