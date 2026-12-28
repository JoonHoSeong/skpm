import { ranker } from "./ranking.js";
import { installRoute, type Candidate } from "../engine/catalog.js";
import chalk from "chalk";
import type { Skill } from "@skillbrew/registry";
import { detectLocale, localizedDescription } from "../lib/locale.js";
import { accessSummary, fail, type Kind } from "@skillbrew/registry/v2";

export interface SearchOptions {
  compact?: boolean;
  withRoute?: boolean;
  limit?: string;
  page?: string;
  all?: boolean;
  lang?: string;
  source?: string;
  leaderboard?: boolean;
  minInstalls?: string;
  channel?: string;
  verifyQuality?: boolean;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number | null {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) return null;
  const n = Number.parseInt(raw, 10);
  return n >= 1 ? n : null;
}

function computeQualityBadges(skill: Skill): string[] {
  const badges: string[] = [];

  badges.push(chalk.gray(skill.source));
  if (typeof skill.stars === "number") badges.push(chalk.magenta(skill.stars+" stars"));
  // Updated recently
  if (skill.updatedAt) {
    const daysSinceUpdate = Math.floor((Date.now() - new Date(skill.updatedAt).getTime()) / (24 * 60 * 60 * 1000));
    if (daysSinceUpdate < 30) badges.push(chalk.green("🕐 updated recently"));
    else if (daysSinceUpdate < 90) badges.push(chalk.yellow("🕐 updated < 90d"));
  }

  // Target compatibility
  if (skill.targets && skill.targets.length > 0) {
    const targetCount = skill.targets.length;
    badges.push(chalk.blue(`📋 ${targetCount} targets`));
  }

  return badges;
}

function formatQualityLine(badges: string[]): string {
  return "  " + badges.join("  ");
}

type SearchSkill = Skill & { installRoute?: ReturnType<typeof installRoute>; catalogOnly?: boolean };

export function asSkill(candidate:Candidate):SearchSkill & {permissions?:string[]} {
  const m=candidate.manifest;
  const route=installRoute(candidate);
  return {...m,installRoute:route,catalogOnly:route==="catalog" || undefined,
    permissions:accessSummary(m),name:m.title??m.id,tags:[m.kind,m.source],repoUrl:m.upstream??"https://skillbrew.slothprogrammer.cloud",
    files:Object.keys(m.hashes),contentHash:m.digest};
}
export function search(keywords:string[],data:SearchSkill[],kind:Kind,opts:SearchOptions={}) {
  const limit=parsePositiveInt(opts.limit,10),page=parsePositiveInt(opts.page,1);
  if(!limit||!page||!Number.isSafeInteger(page*limit))fail("INPUT","Positive --limit and --page required");
  const {terms,score}=ranker(keywords);
  if(!terms.length)fail("INPUT","Enter search terms");
  const q=terms.join(" ");
  const sourceFilter=opts.source?.trim().toLowerCase();
  const minInstalls=Number(opts.minInstalls??0);
  if(!Number.isSafeInteger(minInstalls)||minInstalls<0)fail("INPUT","Expected a non-negative installation count");
  const useLeaderboard=opts.leaderboard ?? false;
  const verifyQuality=opts.verifyQuality ?? false;

  const now=Date.now();
  const ranked=data.flatMap(skill=>{
    if(opts.withRoute && skill.catalogOnly)return [];
    if(sourceFilter && skill.source.toLowerCase()!==sourceFilter)return [];
    const installs=skill.installs;
    if(minInstalls && (typeof installs!=="number" || installs<minInstalls))return [];
    const relevance=score(skill);
    if(!relevance)return [];
    const popularity = Math.log10((skill.stars || 0) + 1) * 50;
    const recency = skill.updatedAt ? Math.max(0, 1 - (now - new Date(skill.updatedAt).getTime()) / (90 * 24 * 60 * 60 * 1000)) * 30 : 0;
    const officialSources = ["curated"]; // curated = official
    const sourceRep = officialSources.includes(skill.source) ? 20 : skill.source === "community" ? 10 : 0;
    const leaderboardScore = useLeaderboard ? (popularity + recency + sourceRep) : 0;
    return [{skill, score: relevance + leaderboardScore, relevance}];
  }).sort((a,b) => b.score - a.score || Number(Boolean(a.skill.catalogOnly))-Number(Boolean(b.skill.catalogOnly)) || b.relevance - a.relevance || a.skill.id.localeCompare(b.skill.id));

  // Keep alternate publishers accessible without filling the first page with copies.
  const seen=new Set<string>();
  const alternatives:typeof ranked=[];
  const matchesWithScore=ranked.filter(item=>{
    if(opts.compact&&seen.has(item.skill.id)){alternatives.push(item);return false;}
    seen.add(item.skill.id);
    return true;
  }).concat(alternatives);
  const start=opts.all?0:(page-1)*limit;
  if(start&&start>=matchesWithScore.length)fail("INPUT","Page out of range");
  const results=matchesWithScore.slice(start,opts.all?undefined:start+limit).map(({skill})=>{
    const installRef=("kind" in skill ? skill.source : "legacy")+":"+kind+":"+skill.id;
    const route=skill.installRoute??"legacy";
    const stars=typeof skill.stars==="number"?skill.stars:undefined;
    if(opts.compact)return {
      id:skill.id, installRef, installRoute:route, catalogOnly:skill.catalogOnly,
      description:skill.description.slice(0,80),
      descriptionKo:opts.lang==="ko"?localizedDescription(skill,"ko")?.text.slice(0,80):undefined,
      stars,
    };
    return {...skill,stars,installRef,installRoute:route};
  });
  const end=start+results.length,total=matchesWithScore.length;

  if(opts.compact)return {data:{kind,total,start,results},text:results.map(s=>s.installRef+" "+s.description).join("\n")};
  const lines=[q+" 검색 결과 "+total+"개 ("+(total?start+1:0)+"~"+end+"번 표시)"];
  if (useLeaderboard) lines.push(chalk.cyan("  리더보드 모드: 인기도(별)+최신성+공식소스 가중치 적용"));
  if (verifyQuality) lines.push(chalk.cyan("  품질 배지: 출처/별/최신성/대상"));

  for(const [i,item] of matchesWithScore.slice(start, opts.all ? undefined : start+limit).entries()){
    const s = item.skill;
    const ref = ("kind" in s ? s.source : "legacy")+":"+kind+":"+s.id;
    const route = s.installRoute??"legacy";
    const routeTag = s.catalogOnly ? chalk.yellow(" [catalog-only]") : chalk.green(" ["+route+"]");
    const loc=localizedDescription(s,detectLocale(opts.lang));
    const num = start+i+1;
    lines.push(num+". "+chalk.bold(s.id)+" "+s.version+" ["+s.source+"]"+routeTag+" "+s.targets.join(", "));
    lines.push("  Install: "+ref);

    // Quality badges line
    if (verifyQuality || useLeaderboard) {
      const badges = computeQualityBadges(s);
      lines.push(formatQualityLine(badges));
    }

    if(loc)lines.push("  "+loc.label+" "+loc.text);
    lines.push("  EN "+s.description);
    if(s.repoUrl&&s.repoUrl.startsWith("https://"))lines.push("  Repo "+s.repoUrl);
  }
  if(end<total)lines.push((total-end)+" more: --page "+(page+1));
  return {data:{kind,total,start,results},text:lines.join("\n")};
}

export type DiscoverSkill = SearchSkill & { kind: Kind };

export interface DiscoverOptions extends SearchOptions {
  kinds?: Kind[];
}

export function discover(keywords: string[], data: DiscoverSkill[], opts: DiscoverOptions = {}) {
  const limit = parsePositiveInt(opts.limit, 10);
  const page = parsePositiveInt(opts.page, 1);
  if (!limit || !page || !Number.isSafeInteger(page * limit)) fail("INPUT", "Positive --limit and --page required");
  const { terms, score } = ranker(keywords);
  if (!terms.length) fail("INPUT", "Enter search terms");
  const q = terms.join(" ");
  const kindFilter = opts.kinds?.length ? new Set(opts.kinds) : undefined;
  const sourceFilter = opts.source?.trim().toLowerCase();
  const minInstalls = Number(opts.minInstalls ?? 0);
  if (!Number.isSafeInteger(minInstalls) || minInstalls < 0) fail("INPUT", "Expected a non-negative installation count");
  const useLeaderboard = opts.leaderboard ?? false;
  const verifyQuality = opts.verifyQuality ?? false;
  const now = Date.now();

  const ranked = data.flatMap(item => {
    if (kindFilter && !kindFilter.has(item.kind)) return [];
    if (opts.withRoute && item.catalogOnly) return [];
    if (sourceFilter && item.source.toLowerCase() !== sourceFilter) return [];
    const installs = item.installs;
    if (minInstalls && (typeof installs !== "number" || installs < minInstalls)) return [];
    const relevance = score(item);
    if (!relevance) return [];
    const popularity = Math.log10((item.stars || 0) + 1) * 50;
    const recency = item.updatedAt ? Math.max(0, 1 - (now - new Date(item.updatedAt).getTime()) / (90 * 24 * 60 * 60 * 1000)) * 30 : 0;
    const sourceRep = item.source === "curated" ? 20 : item.source === "community" ? 10 : 0;
    const leaderboardScore = useLeaderboard ? (popularity + recency + sourceRep) : 0;
    return [{ item, score: relevance + leaderboardScore, relevance }];
  }).sort((a, b) =>
    b.score - a.score ||
    Number(Boolean(a.item.catalogOnly)) - Number(Boolean(b.item.catalogOnly)) ||
    b.relevance - a.relevance ||
    a.item.kind.localeCompare(b.item.kind) ||
    a.item.id.localeCompare(b.item.id)
  );

  const seen = new Set<string>();
  const alternatives: typeof ranked = [];
  const matches = ranked.filter(entry => {
    const dedupeKey = `${entry.item.kind}:${entry.item.id}`;
    if (opts.compact && seen.has(dedupeKey)) {
      alternatives.push(entry);
      return false;
    }
    seen.add(dedupeKey);
    return true;
  }).concat(alternatives);

  const start = opts.all ? 0 : (page - 1) * limit;
  if (start && start >= matches.length) fail("INPUT", "Page out of range");
  const slice = matches.slice(start, opts.all ? undefined : start + limit);
  const results = slice.map(({ item }) => {
    const installRef = `${item.source}:${item.kind}:${item.id}`;
    const route = item.installRoute ?? "legacy";
    const stars = typeof item.stars === "number" ? item.stars : undefined;
    if (opts.compact) {
      return {
        kind: item.kind,
        id: item.id,
        installRef,
        installRoute: route,
        catalogOnly: item.catalogOnly,
        description: item.description.slice(0, 80),
        descriptionKo: opts.lang === "ko" ? localizedDescription(item, "ko")?.text.slice(0, 80) : undefined,
        stars,
      };
    }
    return { ...item, stars, installRef, installRoute: route };
  });

  const end = start + results.length;
  const total = matches.length;
  if (opts.compact) {
    return {
      data: { kinds: opts.kinds ?? ["skill", "agent", "mcp", "rule", "command", "hook"], total, start, results },
      text: results.map(s => `[${s.kind}] ${s.installRef} ${s.description}`).join("\n"),
    };
  }

  const lines = [`${q} 통합 검색 결과 ${total}개 (${total ? start + 1 : 0}~${end}번 표시)`];
  if (useLeaderboard) lines.push(chalk.cyan("  리더보드 모드: 인기도(별)+최신성+공식소스 가중치 적용"));
  if (verifyQuality) lines.push(chalk.cyan("  품질 배지: 출처/별/최신성/대상"));
  for (const [i, entry] of slice.entries()) {
    const s = entry.item;
    const ref = `${s.source}:${s.kind}:${s.id}`;
    const route = s.installRoute ?? "legacy";
    const routeTag = s.catalogOnly ? chalk.yellow(" [catalog-only]") : chalk.green(` [${route}]`);
    const loc = localizedDescription(s, detectLocale(opts.lang));
    lines.push(`${start + i + 1}. [${s.kind}] ${chalk.bold(s.id)} ${s.version} [${s.source}]${routeTag} ${s.targets.join(", ")}`);
    lines.push(`  Install: ${ref}`);
    if (verifyQuality || useLeaderboard) lines.push(formatQualityLine(computeQualityBadges(s)));
    if (loc) lines.push(`  ${loc.label} ${loc.text}`);
    lines.push(`  EN ${s.description}`);
  }
  if (end < total) lines.push(`${total - end} more: --page ${page + 1}`);
  return {
    data: { kinds: opts.kinds ?? ["skill", "agent", "mcp", "rule", "command", "hook"], total, start, results },
    text: lines.join("\n"),
  };
}
