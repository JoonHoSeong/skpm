#!/usr/bin/env node
/**
 * build-artifacts.mts — v0.3.8 아티팩트 빌드 파이프라인
 * 
 * 입력: catalog.json (with sourceRevision, sourcePath)
 * 출력: runs/<runId>/summary.json, items.ndjson, plan.json
 * 아티팩트 저장: artifacts/sha256/<digest>.json
 */

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetch } from "undici";
import { Manifest as ManifestSchema, Metadata, verifyArtifact } from "../src/v2.js";
import { scanManifest, isPinnedRevision, formatFindings, type SecurityScanResult } from "../src/security.js";
import { sendSecurityAlert, securityWebhookFromEnv } from "../src/notifications.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(__dirname, "..");
const catalogPath = join(pkgRoot, "catalog.json");
const sourcesPath = join(pkgRoot, "catalog-sources.json");
const eccSelectedPath = join(pkgRoot, "src", "ecc-selected.json");

// ============================================================
// Type definitions (from contracts.ts, kept local for isolation)
// ============================================================

interface Manifest {
  schemaVersion: 2;
  source: string;
  kind: string;
  id: string;
  version: string;
  revision: string;
  title?: string;
  description: string;
  author: string;
  license: string;
  upstream?: string;
  targets: string[];
  dependencies: string[];
  minCli: string;
  notes: string;
  permissions: string[];
  requires: string[];
  agent?: {
    name: string;
    description: string;
    model?: string;
    tools: string[];
    deny: string[];
    skills: string[];
    extra: string[];
    restricted: boolean;
  };
  digest: string;
  adapter: string;
  hashes: Record<string, string>;
  variants: Record<string, Record<string, string>>;
  sourceRevision?: string;
  sourcePath?: string;
  licensePath?: string;
}

interface CatalogPayload {
  schemaVersion: 2;
  updatedAt: string;
  items: Manifest[];
}

interface CatalogSource {
  id: string;
  repo: string;
  branch: string;
  type: string;
  license: string;
  perItemLicense?: boolean;
}

interface BuildArtifactInput {
  manifest: Manifest;
  sourceRevision: string;
  sourcePath: string;
  files: Record<string, string>;
}

interface BuildArtifactOutput {
  key: string;
  sourceRevision: string;
  sourcePath: string;
  version: string;
  digest: string;
  status: "published" | "ready" | "review" | "blocked" | "failed" | "excluded";
  reasonCode: string;
  eligibleTargets: string[];
  attempts: number;
  definition?: Record<string, unknown>;
  error?: string;
  securityScan?: SecurityScanResult;
}

interface RunSummary {
  runId: string;
  startedAt: string;
  finishedAt?: string;
  catalogHash: string;
  sourceRevisions: Record<string, string>;
  totalInput: number;
  uniqueKeys: number;
  results: BuildArtifactOutput[];
  byStatus: Record<string, number>;
  securityStats?: {
    scanned: number;
    blockedBySecurity: number;
    reviewBySecurity: number;
    unpinnedRevision: number;
    totalFindings: number;
  };
}

// ============================================================
// Pure functions (no side effects at import time)
// ============================================================

function sha256(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
}

function parseCatalog(json: string): CatalogPayload {
  const parsed = JSON.parse(json);
  if (parsed.schemaVersion !== 2 || !Array.isArray(parsed.items)) {
    throw new Error("Invalid catalog format");
  }
  return parsed;
}

function computeCatalogHash(items: Manifest[]): string {
  const sorted = [...items].sort((a, b) => {
    const ka = `${a.source}:${a.kind}:${a.id}`;
    const kb = `${b.source}:${b.kind}:${b.id}`;
    return ka.localeCompare(kb);
  });
  return sha256(canonical(sorted.map(m => ({
    source: m.source, kind: m.kind, id: m.id, version: m.version, digest: m.digest
  }))));
}

function normalizeId(id: string): string {
  return id.replace(/\.(md|json|toml)$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function detectLicense(text: string): string | null {
  if (/Apache License[\s\S]{0,80}Version 2\.0/i.test(text)) return "Apache-2.0";
  if (/MIT License|Permission is hereby granted, free of charge/i.test(text)) return "MIT";
  if (/BSD 3-Clause|BSD-3-Clause/i.test(text)) return "BSD-3-Clause";
  if (/BSD 2-Clause|BSD-2-Clause/i.test(text)) return "BSD-2-Clause";
  if (/ISC License/i.test(text)) return "ISC";
  if (/CC0 1\.0|Creative Commons Zero/i.test(text)) return "CC0-1.0";
  return null;
}

// Fetch with GitHub token support
async function fetchText(url: string, token?: string): Promise<string> {
  const headers: Record<string, string> = {
    "User-Agent": "skillbrew-build/1.0",
    Accept: "application/vnd.github+json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function fetchJson<T>(url: string, token?: string): Promise<T> {
  const headers: Record<string, string> = {
    "User-Agent": "skillbrew-build/1.0",
    Accept: "application/vnd.github+json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return (await res.json()) as T;
}

// Get Git tree at a specific commit SHA
async function fetchTreeAtSha(repo: string, sha: string, token?: string): Promise<string[]> {
  const data = await fetchJson<{ tree: Array<{ path: string; type: string }> }>(
    `https://api.github.com/repos/${repo}/git/trees/${sha}?recursive=1`,
    token
  );
  return data.tree.filter(n => n.type === "blob").map(n => n.path);
}

// Get file content at a specific commit SHA
async function fetchFileAtSha(repo: string, sha: string, path: string, token?: string): Promise<string> {
  return fetchText(`https://raw.githubusercontent.com/${repo}/${sha}/${path}`, token);
}

// Build file map for a manifest using its sourceRevision and sourcePath
async function collectFiles(
  manifest: Manifest,
  source: CatalogSource,
  token?: string
): Promise<{ files: Record<string, string>; sourceRevision: string; sourcePath: string }> {
  const sourceRevision = manifest.sourceRevision ?? source.branch;
  
  // Determine sourcePath from upstream or construct from kind/id
  let sourcePath = manifest.sourcePath ?? "";
  if (!sourcePath || sourcePath.startsWith("https://")) {
    // Construct from kind and id
    const kindDir = manifest.kind === "skill" ? "skills" :
                    manifest.kind === "agent" ? "agents" :
                    manifest.kind === "rule" ? "rules" :
                    manifest.kind === "command" ? "commands" :
                    manifest.kind === "hook" ? "hooks" :
                    manifest.kind === "mcp" ? "mcp-configs" : "";
    if (kindDir) {
      sourcePath = `${kindDir}/${manifest.id}`;
    }
  }
  
  if (!sourcePath) {
    throw new Error(`Missing sourcePath for ${manifest.source}:${manifest.kind}:${manifest.id}`);
  }

  const rawBase = `https://raw.githubusercontent.com/${source.repo}/${sourceRevision}`;
  const files: Record<string, string> = {};
  const mainFile = `${manifest.kind.toUpperCase()}.md`;
  
  // Try to fetch the main file from sourcePath
  try {
    const mainUrl = `${rawBase}/${sourcePath}/${mainFile}`;
    files[mainFile] = await fetchText(mainUrl, token);
  } catch (e) {
    // Try alternative: sourcePath might already include the filename
    try {
      const mainUrl = `${rawBase}/${sourcePath}`;
      files[mainFile] = await fetchText(mainUrl, token);
    } catch {
      // Try common alternative paths
      const altPaths = [
        `${sourcePath}.md`,
        `${manifest.id}.md`,
        `packages/${sourcePath}/${mainFile}`,
      ];
      let found = false;
      for (const alt of altPaths) {
        try {
          files[mainFile] = await fetchText(`${rawBase}/${alt}`, token);
          found = true;
          break;
        } catch {}
      }
      if (!found) {
        throw new Error(`Could not fetch main file for ${manifest.source}:${manifest.kind}:${manifest.id}`);
      }
    }
  }

  if (manifest.kind === "skill" && manifest.licensePath) {
    const licensePath = manifest.licensePath;
    if (!/^(?:[\w.-]+\/)*LICENSE(?:\.txt|\.md)?$/i.test(licensePath) ||
        licensePath.split("/").some(p => p === ".." || p === ".")) throw new Error("Invalid license path");
    files.LICENSE = await fetchFileAtSha(source.repo, sourceRevision, licensePath, token);
  } else try {
    files.LICENSE = await fetchText(`${rawBase}/LICENSE`, token);
  } catch {
    files.LICENSE = `${source.license} License (${source.repo})`;
  }

  if (manifest.kind === "skill") {
    const folder = sourcePath.replace(/(?:^|\/)SKILL\.md$/, "");
    const prefix = folder ? folder + "/" : "";
    for (const name of Object.keys(ManifestSchema.strip().parse(manifest).hashes)) {
      if (name === "SKILL.md" || name === "LICENSE") continue;
      files[name] = await fetchFileAtSha(source.repo, sourceRevision, prefix + name, token);
    }
  }

  // For agents/rules/commands, fetch extra files from the same directory
  if (["agent", "rule", "command"].includes(manifest.kind)) {
    const dir = sourcePath.includes("/") ? sourcePath.slice(0, sourcePath.lastIndexOf("/")) : "";
    if (dir) {
      try {
        const tree = await fetchTreeAtSha(source.repo, sourceRevision, token);
        const extraFiles = tree.filter(f => f.startsWith(dir + "/") && !f.endsWith("/README.md") && !f.endsWith(`/${mainFile}`) && !f.endsWith("/LICENSE"));
        for (const extraFile of extraFiles) {
          const name = extraFile.slice(dir.length + 1);
          if (!files[name]) {
            files[name] = await fetchText(`${rawBase}/${extraFile}`, token);
          }
        }
      } catch {}
    }
  }

  return {
    files,
    sourceRevision,
    sourcePath,
  };
}

// Validate definition and compute manifest
function validateAndRelease(input: BuildArtifactInput): { manifest: Manifest; definition: Record<string, unknown> } {
  const { manifest, files, sourceRevision, sourcePath } = input;
  
  if (manifest.kind === "skill") {
    const definition = verifyArtifact(ManifestSchema.strip().parse(manifest), { ...Metadata.strip().parse(manifest), files });
    return { manifest, definition };
  }

  // Compute new digest from fetched files (rebuild from source)
  const newManifest = { ...manifest, files };
  const newDigest = sha256(canonical(newManifest));
  
  // Update manifest with new digest
  const updatedManifest = { ...manifest, digest: newDigest };
  
  return { manifest: updatedManifest, definition: { ...updatedManifest, files } };
}

// Classify result status
function classifyResult(
  manifest: Manifest,
  localManifest: Manifest | null,
  securityScan: SecurityScanResult | null,
  error?: Error
): BuildArtifactOutput["status"] {
  if (error) {
    if (error.message.includes("license") || error.message.includes("LICENSE")) return "blocked";
    if (error.message.includes("HTTP 404") || error.message.includes("Not Found")) return "failed";
    return "review";
  }
  
  // Version pinning check: sourceRevision must be a 40/64 char hex SHA
  if (!isPinnedRevision(manifest.sourceRevision)) {
    return "blocked";
  }
  
  // Security scan check: high severity → blocked, medium → review
  if (securityScan) {
    if (securityScan.verdict === "blocked") return "blocked";
    if (securityScan.verdict === "review") return "review";
  }
  
  // If we have a local manifest with same digest, it's published
  if (localManifest && localManifest.digest === manifest.digest) {
    return "published";
  }
  
  // Check for review conditions
  if (manifest.permissions.length > 0) return "review";
  if (manifest.kind === "hook" || manifest.kind === "mcp") return "review";
  if (manifest.agent?.restricted) return "review";
  if (manifest.agent?.model && manifest.agent.model !== "inherit") return "review";
  if (manifest.agent?.skills.length) return "review";
  
  return "ready";
}

// ============================================================
// Main pipeline (side effects only here)
// ============================================================

async function main() {
  const runId = `run_${sha256(Date.now() + Math.random().toString()).slice(0, 16)}`;
  const startedAt = new Date().toISOString();
  const runsDir = join(pkgRoot, "runs", runId);
  mkdirSync(runsDir, { recursive: true });

  const token = process.env.GITHUB_TOKEN;
  
  // Load catalog
  const catalogJson = readFileSync(catalogPath, "utf8");
  const catalog = parseCatalog(catalogJson);
  const catalogHash = computeCatalogHash(catalog.items);
  
  // Load sources
  const { sources } = JSON.parse(readFileSync(sourcesPath, "utf8")) as { sources: CatalogSource[] };
  const sourceById = new Map(sources.map(s => [s.id, s]));
  
  // Load source revisions
  const sourceRevisions: Record<string, string> = {};
  for (const source of sources) {
    try {
      const data = await fetchJson<{ commit: { sha: string } }>(
        `https://api.github.com/repos/${source.repo}/branches/${source.branch}`,
        token
      );
      sourceRevisions[source.id] = data.commit.sha;
    } catch {
      sourceRevisions[source.id] = source.branch;
    }
  }

  // Load ecc-selected for starter items
  let starterKeep = new Map<string, Manifest>();
  if (existsSync(eccSelectedPath)) {
    const starter = JSON.parse(readFileSync(eccSelectedPath, "utf8"));
    for (const item of starter) {
      const key = `${item.source}:${item.kind}:${item.id}`;
      // For now, skip - would need full Definition.parse
    }
  }

  console.log(`[${runId}] Building artifacts for ${catalog.items.length} items from ${sources.length} sources`);

  const results: BuildArtifactOutput[] = [];
  const byStatus: Record<string, number> = {
    published: 0, ready: 0, review: 0, blocked: 0, failed: 0, excluded: 0
  };

  // Process items in batches
  const BATCH_SIZE = 50;
  for (let i = 0; i < catalog.items.length; i += BATCH_SIZE) {
    const batch = catalog.items.slice(i, i + BATCH_SIZE);
    
    await Promise.all(batch.map(async (manifest) => {
      // Skip awesome-remote-mcp items (remote MCP servers from README, not actual files)
      if (manifest.source === "awesome-remote-mcp") {
        const key = `${manifest.source}:${manifest.kind}:${manifest.id}`;
        const output: BuildArtifactOutput = {
          key,
          sourceRevision: manifest.sourceRevision ?? "unknown",
          sourcePath: manifest.sourcePath ?? "",
          version: manifest.version,
          digest: manifest.digest,
          status: "excluded",
          reasonCode: "REMOTE_MCP_LIST",
          eligibleTargets: manifest.targets,
          attempts: 1,
        };
        results.push(output);
        byStatus.excluded++;
        return;
      }
      const key = `${manifest.source}:${manifest.kind}:${manifest.id}`;
      
      try {
        const source = sourceById.get(manifest.source);
        if (!source) {
          throw new Error(`Source not found: ${manifest.source}`);
        }
        
        // Collect files from source using manifest's sourceRevision and sourcePath
        const { files, sourceRevision, sourcePath } = await collectFiles(manifest, source, token);
        
        // Security scan: check for malicious patterns in file contents
        const securityScan = scanManifest(files);
        
        // Validate and compute
        const { definition } = validateAndRelease({
          manifest,
          sourceRevision,
          sourcePath,
          files,
        });
        
        // Classify (now includes security scan and version pinning checks)
        const status = classifyResult(manifest, null, securityScan);
        
        // Build reason code with security findings if blocked/review
        let reasonCode = status === "ready" ? "VALIDATED" : status.toUpperCase();
        if ((status === "blocked" || status === "review") && securityScan.findings.length > 0) {
          const highFindings = securityScan.findings.filter(f => f.severity === "high");
          const mediumFindings = securityScan.findings.filter(f => f.severity === "medium");
          if (highFindings.length > 0) {
            reasonCode = `SECURITY_HIGH:${highFindings.map(f => f.patternId).join(",")}`;
          } else if (mediumFindings.length > 0) {
            reasonCode = `SECURITY_MEDIUM:${mediumFindings.map(f => f.patternId).join(",")}`;
          }
        }
        if (!isPinnedRevision(manifest.sourceRevision)) {
          reasonCode = "UNPINNED_REVISION";
        }
        
        const output: BuildArtifactOutput = {
          key,
          sourceRevision,
          sourcePath,
          version: manifest.version,
          digest: manifest.digest,
          status,
          reasonCode,
          eligibleTargets: manifest.targets,
          attempts: 1,
          definition,
          securityScan: securityScan.findings.length > 0 ? securityScan : undefined,
        };
        
        results.push(output);
        byStatus[status]++;
        
        // Write artifact to local cache (simulating R2)
        const artifactDir = join(pkgRoot, "artifacts", "sha256");
        mkdirSync(artifactDir, { recursive: true });
        writeFileSync(join(artifactDir, `${manifest.digest}.json`), JSON.stringify(definition, null, 2));
        
      } catch (error) {
        const err = error as Error;
        const status = classifyResult(manifest, null, null, err);
        
        const output: BuildArtifactOutput = {
          key,
          sourceRevision: manifest.sourceRevision ?? "unknown",
          sourcePath: manifest.sourcePath ?? "",
          version: manifest.version,
          digest: manifest.digest,
          status,
          reasonCode: err.message.slice(0, 80),
          eligibleTargets: manifest.targets,
          attempts: 1,
          error: err.message,
        };
        
        results.push(output);
        byStatus[status]++;
        
        console.error(`  [FAIL] ${key}: ${err.message}`);
      }
    }));
    
    console.log(`  Processed ${Math.min(i + BATCH_SIZE, catalog.items.length)}/${catalog.items.length}`);
  }

  const finishedAt = new Date().toISOString();
  
  // Security scan statistics
  const securityStats = {
    scanned: results.filter(r => r.securityScan).length,
    blockedBySecurity: results.filter(r => r.status === "blocked" && r.reasonCode.startsWith("SECURITY_HIGH")).length,
    reviewBySecurity: results.filter(r => r.status === "review" && r.reasonCode.startsWith("SECURITY_MEDIUM")).length,
    unpinnedRevision: results.filter(r => r.reasonCode === "UNPINNED_REVISION").length,
    totalFindings: results.reduce((sum, r) => sum + (r.securityScan?.findings.length ?? 0), 0),
  };
  
  // Write summary
  const summary: RunSummary = {
    runId,
    startedAt,
    finishedAt,
    catalogHash,
    sourceRevisions,
    totalInput: catalog.items.length,
    uniqueKeys: new Set(results.map(r => r.key)).size,
    results,
    byStatus,
    securityStats,
  };
  
  writeFileSync(join(runsDir, "summary.json"), JSON.stringify(summary, null, 2));
  
  // Write NDJSON for streaming processing
  const ndjson = results.map(r => JSON.stringify(r)).join("\n");
  writeFileSync(join(runsDir, "items.ndjson"), ndjson);
  
  // Write plan (ready items only, explicit allowlist schema)
  const plan = {
    schemaVersion: 1 as const,
    runId,
    catalogHash,
    items: results
      .filter(r => r.status === "ready")
      .map(r => ({
        status: "ready" as const,
        key: r.key,
        version: r.version,
        digest: r.digest,
        targets: r.eligibleTargets,
      })),
  };
  writeFileSync(join(runsDir, "plan.json"), JSON.stringify(plan, null, 2));

  console.log(`\n[${runId}] Complete:`);
  console.log(`  Total: ${results.length}`);
  console.log(`  Published: ${byStatus.published}`);
  console.log(`  Ready: ${byStatus.ready}`);
  console.log(`  Review: ${byStatus.review}`);
  console.log(`  Blocked: ${byStatus.blocked}`);
  console.log(`  Failed: ${byStatus.failed}`);
  console.log(`  Excluded: ${byStatus.excluded}`);
  console.log(`\nSecurity Scan:`);
  console.log(`  Scanned: ${securityStats.scanned}`);
  console.log(`  Blocked by security: ${securityStats.blockedBySecurity}`);
  console.log(`  Review by security: ${securityStats.reviewBySecurity}`);
  console.log(`  Unpinned revision: ${securityStats.unpinnedRevision}`);
  console.log(`  Total findings: ${securityStats.totalFindings}`);
  console.log(`\nOutputs:`);
  console.log(`  ${join(runsDir, "summary.json")}`);
  console.log(`  ${join(runsDir, "items.ndjson")}`);
  console.log(`  ${join(runsDir, "plan.json")}`);

  // Send notification if critical issues found
  // Slack은 Block Kit, Discord는 embed로 자동 분기 (src/notifications.ts)
  if (securityStats.blockedBySecurity > 0 || securityStats.reviewBySecurity > 0) {
    await sendSecurityAlert(securityWebhookFromEnv(), {
      source: "Build Pipeline",
      severity: securityStats.blockedBySecurity > 0 ? "critical" : "high",
      title: "Security Issues Found",
      description: `The build pipeline identified **${securityStats.blockedBySecurity} blocked items** and **${securityStats.reviewBySecurity} review items**.`,
      details: [
        { name: "Run ID", value: runId },
        { name: "Blocked", value: String(securityStats.blockedBySecurity) },
        { name: "Review", value: String(securityStats.reviewBySecurity) },
        { name: "Unpinned", value: String(securityStats.unpinnedRevision) },
      ],
    });
  }
  console.log(`  ${join(pkgRoot, "artifacts", "sha256")}/*.json`);
}

main().catch(err => {
  console.error("Build failed:", err);
  process.exit(1);
});