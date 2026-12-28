import { z } from "@skillbrew/registry/v2";
import bundledCatalog from "@skillbrew/registry/catalog.json";

export const SearchQuery = z.object({
  q: z.string().min(1).max(200),
  kind: z.enum(["skill", "agent", "rule", "command", "hook", "mcp", "bundle", "profile"]).optional(),
  source: z.string().optional(),
  channel: z.enum(["stable", "beta"]).default("stable"),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  lang: z.enum(["ko", "en", "ja", "zh"]).optional(),
  compact: z.enum(["1", "true"]).optional(),
});

export interface CatalogItemLike {
  source: string;
  kind: string;
  id: string;
  version: string;
  description: string;
  descriptionKo?: string;
  descriptionJa?: string;
  descriptionZh?: string;
  author?: string;
  license?: string;
  upstream?: string;
  targets?: string[];
  digest?: string;
  channel?: string;
  updatedAt?: string;
  stars?: number;
  installs?: number;
}

export interface SearchResult {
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

const OFFICIAL_SOURCES = new Set([
  "ecc",
  "mcp-official",
  "claude-plugins-official",
  "hashicorp-agent-skills",
  "cloudflare-skills",
  "docker-skills",
  "supabase-agent-skills",
  "stripe-ai",
  "expo-skills",
  "openai-skills",
  "anthropics-skills",
  "aws-agent-toolkit",
  "microsoft-skills",
  "google-skills",
]);

let cachedBaseItems: CatalogItemLike[] | null = null;
function getBaseItems(): CatalogItemLike[] {
  if (cachedBaseItems) return cachedBaseItems;
  const raw = (bundledCatalog as { items?: CatalogItemLike[] })?.items;
  cachedBaseItems = Array.isArray(raw) ? raw : [];
  return cachedBaseItems;
}

const ENGLISH_STOP_WORDS = new Set([
  "how", "to", "in", "for", "with", "and", "or", "the", "a", "an", "of", "on", "my", "our",
  "best", "practice", "practices", "way", "using", "use", "build", "create", "make", "set", "up",
  "setup", "configure", "run", "check", "manage", "handle", "improve", "write", "add", "from", "into",
  "production", "safely", "automatically", "help", "need", "want", "app", "project", "guide",
  "harden", "optimize", "audit", "migrate", "automate", "secure", "flaky", "size", "stage", "multi",
  "verify", "verification", "accessible", "components", "policies", "bindings", "modules", "workflows", "release",
]);

const STEM_EXCEPTIONS = new Set([
  "aws", "css", "k8s", "postgres", "nextjs", "devops", "actions", "workers", "skills",
  "redis", "express", "nestjs", "cypress", "docs", "hooks", "mcp", "sql", "api",
]);

function stemEn(word: string): string {
  if (word.length < 5 || STEM_EXCEPTIONS.has(word)) return word;
  if (word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us") && !word.endsWith("is")) {
    return word.slice(0, -1);
  }
  return word;
}

export async function searchCatalogItems(
  params: Record<string, string>,
  publishedItems: CatalogItemLike[] = [],
) {
  const query = SearchQuery.parse(params);
  const rawTerms = query.q.toLowerCase().split(/\s+/).filter(Boolean);
  const usefulTerms = rawTerms.filter(t => !ENGLISH_STOP_WORDS.has(t));
  const terms = [...new Set(usefulTerms.length ? usefulTerms : rawTerms)];
  const phrase = terms.join("-");

  const merged = new Map<string, CatalogItemLike>();
  for (const item of getBaseItems()) {
    merged.set(`${item.source}:${item.kind}:${item.id}`, item);
  }
  for (const pub of publishedItems) {
    merged.set(`${pub.source}:${pub.kind}:${pub.id}`, pub);
  }

  const now = Date.now();
  const scored: SearchResult[] = [];
  for (const row of merged.values()) {
    if (query.kind && row.kind !== query.kind) continue;
    if (query.source && row.source.toLowerCase() !== query.source.toLowerCase()) continue;
    if (query.channel === "beta" && row.channel && row.channel !== "beta") continue;

    const idLower = row.id.toLowerCase();
    const descLower = (row.description ?? "").toLowerCase();
    const authorLower = (row.author ?? "").toLowerCase();
    const sourceLower = row.source.toLowerCase();
    const haystack = `${idLower} ${descLower} ${authorLower} ${sourceLower} ${(row.descriptionKo ?? "").toLowerCase()}`;

    let score = 0;
    let matched = 0;
    let idHits = 0;
    const idTokens = idLower.split(/[-_./]/);
    for (const t of terms) {
      const stemmed = stemEn(t);
      const variants = stemmed !== t ? [t, stemmed] : [t];
      if (variants.some(v => idTokens.includes(v))) {
        score += 150;
        matched++;
        idHits++;
      } else if (variants.some(v => idLower.includes(v))) {
        score += 90;
        matched++;
        idHits++;
      } else if (variants.some(v => descLower.includes(v))) {
        score += 30;
        matched++;
      } else if (variants.some(v => haystack.includes(v))) {
        score += 10;
        matched++;
      }
    }

    if (matched === 0) continue;
    if (terms.length > 1) {
      if (matched === terms.length) {
        score += 400;
      } else if (idHits >= 1 || matched >= Math.ceil(terms.length / 2)) {
        score = Math.round(score * (matched / terms.length));
      } else {
        continue;
      }
    }
    if (idLower === phrase || idLower === query.q.toLowerCase()) score += 1000;

    const installs = typeof row.installs === "number" ? row.installs : 0;
    score += Math.log10(installs + 1) * 30;
    if (row.updatedAt) {
      const days = Math.floor((now - new Date(row.updatedAt).getTime()) / (24 * 60 * 60 * 1000));
      if (days < 30) score += 25;
      else if (days < 90) score += 10;
    }
    const isOfficial = OFFICIAL_SOURCES.has(row.source);
    if (isOfficial) score += 20;

    const localized =
      query.lang === "ko" ? row.descriptionKo
      : query.lang === "ja" ? row.descriptionJa
      : query.lang === "zh" ? row.descriptionZh
      : undefined;

    scored.push({
      id: row.id,
      ref: `${row.source}:${row.kind}:${row.id}`,
      kind: row.kind,
      version: row.version,
      description: row.description ?? "",
      descriptionLocalized: localized,
      author: row.author ?? row.source,
      license: row.license ?? "unknown",
      source: row.source,
      upstream: row.upstream,
      targets: Array.isArray(row.targets) ? row.targets : [],
      quality: {
        canDistribute: true,
        channel: row.channel ?? "stable",
        signed: Boolean(row.digest),
        installCount: installs,
        sourceReputation: isOfficial ? "official" : "community",
        githubStars: typeof row.stars === "number" ? row.stars : undefined,
        lastUpdated: row.updatedAt,
      },
      score,
    });
  }

  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const slice = scored.slice(query.offset, query.offset + query.limit);
  const isCompact = query.compact === "1" || query.compact === "true";

  return {
    schemaVersion: 2,
    ok: true,
    query: query.q,
    total: scored.length,
    limit: query.limit,
    offset: query.offset,
    results: isCompact
      ? slice.map(r => ({
          id: r.id,
          ref: r.ref,
          kind: r.kind,
          version: r.version,
          source: r.source,
          description: r.description.slice(0, 80),
          ...(r.descriptionLocalized ? { descriptionLocalized: r.descriptionLocalized.slice(0, 80) } : {}),
        }))
      : slice,
  };
}
