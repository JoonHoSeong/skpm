#!/usr/bin/env node
/**
 * enhance-catalog.mts — Enhance existing catalog.json with additional fields
 * 
 * Reads the existing catalog.json and adds:
 * - sourceRevision: commit SHA (or branch name as fallback)
 * - sourcePath: path to the source file in the repo
 * - Extra files: collects all files in the same directory as the main file
 * 
 * Uses raw.githubusercontent.com URLs which don't require auth for public repos.
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetch } from "undici";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(__dirname, "..");
const catalogPath = join(pkgRoot, "catalog.json");
const sourcesPath = join(pkgRoot, "catalog-sources.json");
const outputPath = join(pkgRoot, "catalog.enhanced.json");

interface CatalogSource {
  id: string;
  repo: string;
  branch: string;
  type: string;
  license: string;
  perItemLicense?: boolean;
}

interface Manifest {
  schemaVersion: number;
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
  digest: string;
  adapter: string;
  hashes: Record<string, string>;
  variants: Record<string, Record<string, string>>;
  sourceRevision?: string;
  sourcePath?: string;
  agent?: any;
}

interface CatalogPayload {
  schemaVersion: 2;
  updatedAt: string;
  items: Manifest[];
}

const { sources } = JSON.parse(readFileSync(sourcesPath, "utf8")) as { sources: CatalogSource[] };

// Build source info map
const sourceById = new Map<string, CatalogSource>();
for (const src of sources) {
  sourceById.set(src.id, src);
}

// Load existing catalog
const existingCatalog = JSON.parse(readFileSync(catalogPath, "utf8")) as CatalogPayload;
console.log(`Loaded ${existingCatalog.items.length} items from catalog.json`);

// Build a map of source to branch name
const sourceBranchMap = new Map<string, string>();
for (const src of sources) {
  sourceBranchMap.set(src.id, src.branch);
}

async function fetchText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "skillbrew-enhance/1.0" }
    });
    if (!res.ok) return null;
    return res.text();
  } catch {
    return null;
  }
}

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "skillbrew-enhance/1.0", Accept: "application/json" }
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchTreeFromGithub(repo: string, branch: string): Promise<string[] | null> {
  // Try GitHub API first (no auth needed for public repos, but rate limited)
  const apiUrl = `https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`;
  const data = await fetchJson<{ tree: Array<{ path: string; type: string }> }>(apiUrl);
  if (data?.tree) {
    return data.tree.filter((n) => n.type === "blob").map((n) => n.path);
  }
  return null;
}

async function collectExtraFiles(repo: string, branch: string, basePath: string): Promise<Record<string, string>> {
  const tree = await fetchTreeFromGithub(repo, branch);
  if (!tree) return {};
  
  const matchingFiles = tree.filter(p => p.startsWith(basePath) && !/\/README\.md$/i.test(p) && p !== basePath);
  const files: Record<string, string> = {};
  
  for (const rel of matchingFiles) {
    try {
      const url = `https://raw.githubusercontent.com/${repo}/${branch}/${rel}`;
      const content = await fetchText(url);
      if (content) {
        const name = rel.slice(basePath.length + 1);
        files[name] = content;
      }
    } catch {
      // Skip files that can't be fetched
    }
  }
  return files;
}

async function enhanceManifest(manifest: Manifest): Promise<Manifest> {
  const source = sourceById.get(manifest.source);
  if (!source) {
    // No source info, keep as is
    return manifest;
  }

  const branch = source.branch;
  const repo = source.repo;
  
  // Try to get commit SHA from GitHub API (may fail due to rate limits)
  let sourceRevision = branch;
  try {
    const commitData = await fetchJson<{ commit: { sha: string } }>(
      `https://api.github.com/repos/${repo}/branches/${branch}`
    );
    if (commitData?.commit?.sha) {
      sourceRevision = commitData.commit.sha;
    }
  } catch {
    // Use branch name as fallback
  }

  // Extract sourcePath from upstream URL
  let sourcePath = manifest.upstream || "";
  if (sourcePath) {
    // Remove the blob base URL to get the path
    const blobBase = `https://github.com/${repo}/blob/`;
    if (sourcePath.startsWith(blobBase)) {
      const shaOrBranch = branch; // We don't know the exact SHA used in upstream
      const prefix = `${blobBase}${shaOrBranch}/`;
      if (sourcePath.startsWith(prefix)) {
        sourcePath = sourcePath.slice(prefix.length);
      }
    }
  }

  // If no upstream, try to construct from kind and id
  if (!sourcePath) {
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

  // Collect extra files from the same directory
  let extraFiles: Record<string, string> = {};
  if (sourcePath) {
    const dir = sourcePath.includes("/") ? sourcePath.slice(0, sourcePath.lastIndexOf("/")) : "";
    if (dir) {
      extraFiles = await collectExtraFiles(repo, branch, dir);
    }
  }

  // Merge extra files into manifest.files
  const enhancedFiles = { ...manifest.files, ...extraFiles };
  
  // Recompute revision if files changed
  let newRevision = manifest.revision;
  if (Object.keys(extraFiles).length > 0) {
    // We need to recompute the revision based on all files
    // But we don't have the original file contents for the main file
    // So we keep the original revision for now
  }

  return {
    ...manifest,
    sourceRevision,
    sourcePath,
    files: enhancedFiles,
  };
}

// Process all items
console.log(`Enhancing ${existingCatalog.items.length} items...`);

const enhancedItems: Manifest[] = [];
let processed = 0;
let failed = 0;

for (const item of existingCatalog.items) {
  try {
    const enhanced = await enhanceManifest(item);
    enhancedItems.push(enhanced);
    processed++;
    if (processed % 500 === 0) {
      console.log(`  Processed ${processed}/${existingCatalog.items.length}`);
    }
  } catch (e) {
    console.error(`Failed to enhance ${item.source}:${item.kind}:${item.id}:`, e);
    enhancedItems.push(item); // Keep original
    failed++;
  }
}

console.log(`Enhanced: ${processed}, Failed: ${failed}`);

const enhancedCatalog: CatalogPayload = {
  schemaVersion: 2,
  updatedAt: new Date().toISOString(),
  items: enhancedItems,
};

const serialized = JSON.stringify(enhancedCatalog);
writeFileSync(outputPath, serialized);
writeFileSync(catalogPath, serialized); // Also overwrite the original
console.log(`Written enhanced catalog to ${outputPath} and ${catalogPath}`);

// Print stats
const bySource: Record<string, Record<string, number>> = {};
for (const item of enhancedItems) {
  bySource[item.source] ??= {};
  bySource[item.source][item.kind] = (bySource[item.source][item.kind] ?? 0) + 1;
}
console.log(JSON.stringify({ total: enhancedItems.length, bySource }, null, 2));