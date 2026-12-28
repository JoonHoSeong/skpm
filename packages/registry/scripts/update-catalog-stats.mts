#!/usr/bin/env node
// Update catalog stats from GitHub API
// Usage: node packages/registry/scripts/update-catalog-stats.mts

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const D1_DATABASE_ID = process.env.CLOUDFLARE_D1_DATABASE_ID || "skillbrew-db";

interface CatalogItem {
  source: string;
  kind: string;
  id: string;
  upstream?: string;
}

interface GitHubRepoInfo {
  stargazers_count: number;
  updated_at: string;
}

async function fetchGitHubRepoInfo(repoUrl: string): Promise<GitHubRepoInfo | null> {
  if (!repoUrl || !repoUrl.includes("github.com")) return null;
  
  try {
    const url = new URL(repoUrl);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/, "");
    
    const headers: Record<string, string> = {
      "Accept": "application/vnd.github.v3+json",
      "User-Agent": "skillbrew-stats-updater",
    };
    
    if (GITHUB_TOKEN) {
      headers["Authorization"] = `token ${GITHUB_TOKEN}`;
    }
    
    const response = await fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers });
    
    if (!response.ok) {
      console.error(`Failed to fetch ${owner}/${repo}: ${response.status}`);
      return null;
    }
    
    const data = await response.json();
    return {
      stargazers_count: data.stargazers_count || 0,
      updated_at: data.updated_at || new Date().toISOString(),
    };
  } catch (error) {
    console.error(`Error fetching GitHub info for ${repoUrl}:`, error);
    return null;
  }
}

async function main() {
  console.log("=== Catalog Stats Updater ===");
  
  // Load catalog items
  const catalogPath = join(process.cwd(), "packages/registry/catalog.json");
  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const items: CatalogItem[] = catalog.items || [];
  
  console.log(`Loaded ${items.length} catalog items`);
  
  // Group by upstream repo to avoid duplicate API calls
  const repoMap = new Map<string, CatalogItem[]>();
  for (const item of items) {
    if (!item.upstream) continue;
    const existing = repoMap.get(item.upstream) || [];
    existing.push(item);
    repoMap.set(item.upstream, existing);
  }
  
  console.log(`Found ${repoMap.size} unique repositories`);
  
  // Fetch GitHub info for each repo
  const statsUpdates: Array<{ key: string; github_stars: number }> = [];
  let processed = 0;
  
  for (const [repoUrl, items] of repoMap) {
    const info = await fetchGitHubRepoInfo(repoUrl);
    if (info) {
      for (const item of items) {
        const key = `${item.source}:${item.kind}:${item.id}`;
        statsUpdates.push({
          key,
          github_stars: info.stargazers_count,
        });
      }
    }
    processed++;
    if (processed % 10 === 0) {
      console.log(`Processed ${processed}/${repoMap.size} repositories`);
    }
    // Rate limit: 5000 requests/hour with token, 60/hour without
    await new Promise(resolve => setTimeout(resolve, GITHUB_TOKEN ? 100 : 1000));
  }
  
  console.log(`Collected stats for ${statsUpdates.length} items`);
  
  // Update D1 database
  // Note: This requires wrangler CLI or direct D1 API access
  // For now, we'll output the stats to a file that can be imported
  const outputPath = join(process.cwd(), "packages/registry/catalog-stats.json");
  const { writeFileSync } = await import("node:fs");
  writeFileSync(outputPath, JSON.stringify(statsUpdates, null, 2));
  
  console.log(`Stats written to ${outputPath}`);
  console.log("Use 'wrangler d1 execute' to import these stats into the database");
}

main().catch(error => {
  console.error("Fatal error:", error);
  process.exit(1);
});