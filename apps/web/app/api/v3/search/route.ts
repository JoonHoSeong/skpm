import { NextRequest } from "next/server";
import { z } from "@skillbrew/registry/v2";
import { getDb } from "@/lib/db";

const SearchQuery = z.object({
  q: z.string().min(1).max(200),
  kind: z.enum(["skill", "agent", "rule", "command", "hook", "mcp", "bundle", "profile"]).optional(),
  source: z.string().optional(),
  channel: z.enum(["stable", "beta"]).default("stable"),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  lang: z.enum(["ko", "en", "ja", "zh"]).optional(),
});

interface SearchResult {
  id: string;
  ref: string;
  kind: string;
  version: string;
  description: string;
  descriptionLocalized?: string;
  author: string;
  license: string;
  source: string;
  upstream?: string;
  targets: string[];
  quality: {
    canDistribute: boolean;
    channel: string;
    signed: boolean;
    installCount: number;
    sourceReputation: "official" | "community" | "personal";
    githubStars?: number;
    lastUpdated?: string;
  };
  score: number;
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const params = Object.fromEntries(url.searchParams);
    const query = SearchQuery.parse(params);

    // Fetch catalog from D1
    const db = await getDb();
    const { results } = await db.prepare(`
      SELECT 
        c.source, c.kind, c.id, c.version, c.description, 
        c.description_ko, c.description_ja, c.description_zh,
        c.author, c.license, c.upstream, c.targets,
        c.digest, c.channel, c.updated_at,
        COALESCE(s.download_count, 0) as download_count,
        COALESCE(s.github_stars, 0) as github_stars
      FROM catalog_items c
      LEFT JOIN catalog_stats s ON c.source || ':' || c.kind || ':' || c.id = s.key
      WHERE 
        (c.kind = ? OR ? IS NULL)
        AND (c.channel = ? OR ? IS NULL)
        AND (
          c.id LIKE ? OR 
          c.description LIKE ? OR 
          c.author LIKE ? OR
          c.upstream LIKE ?
        )
      ORDER BY 
        CASE WHEN c.source IN ('ecc', 'mcp-official', 'claude-plugins-official') THEN 1 ELSE 2 END,
        s.download_count DESC,
        c.updated_at DESC
      LIMIT ? OFFSET ?
    `).bind(
      query.kind || null,
      query.kind || null,
      query.channel,
      query.channel === "stable" ? null : query.channel,
      `%${query.q}%`,
      `%${query.q}%`,
      `%${query.q}%`,
      `%${query.q}%`,
      query.limit,
      query.offset
    ).all();

    const now = Date.now();
    const resultsWithScore: SearchResult[] = results.map((row: any) => {
      const isOfficial = ["ecc", "mcp-official", "claude-plugins-official"].includes(row.source);
      const daysSinceUpdate = row.updated_at ? Math.floor((now - new Date(row.updated_at).getTime()) / (24 * 60 * 60 * 1000)) : 999;
      
      // Calculate relevance score
      let score = 0;
      const q = query.q.toLowerCase();
      if (row.id.toLowerCase() === q) score += 1000;
      else if (row.id.toLowerCase().includes(q)) score += 300;
      if (row.description.toLowerCase().includes(q)) score += 100;
      if (row.author.toLowerCase().includes(q)) score += 50;
      
      // Add popularity score
      score += Math.log10(row.download_count + 1) * 50;
      
      // Add recency score
      if (daysSinceUpdate < 30) score += 30;
      else if (daysSinceUpdate < 90) score += 15;
      
      // Add source reputation score
      if (isOfficial) score += 20;
      
      return {
        id: row.id,
        ref: `${row.source}:${row.kind}:${row.id}`,
        kind: row.kind,
        version: row.version,
        description: row.description,
        descriptionLocalized: query.lang && query.lang !== "en" 
          ? (row[`description_${query.lang}`] || row.description)
          : undefined,
        author: row.author,
        license: row.license,
        source: row.source,
        upstream: row.upstream,
        targets: JSON.parse(row.targets || "[]"),
        quality: {
          canDistribute: true, // Will be checked against license whitelist
          channel: row.channel,
          signed: !!row.digest,
          installCount: row.download_count,
          sourceReputation: isOfficial ? "official" : row.source === "community" ? "community" : "personal",
          githubStars: row.github_stars || undefined,
          lastUpdated: row.updated_at,
        },
        score,
      };
    });

    // Sort by score descending
    resultsWithScore.sort((a, b) => b.score - a.score);

    return Response.json({
      schemaVersion: 2,
      ok: true,
      query: query.q,
      total: resultsWithScore.length,
      limit: query.limit,
      offset: query.offset,
      results: resultsWithScore,
    });
  } catch (error) {
    console.error("Search error:", error);
    return Response.json(
      {
        schemaVersion: 2,
        ok: false,
        error: {
          code: "SEARCH_ERROR",
          message: error instanceof Error ? error.message : "Search failed",
        },
      },
      { status: 500 }
    );
  }
}