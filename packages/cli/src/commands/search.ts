import chalk from "chalk";
import type { Skill } from "@skillbrew/registry";
import { detectLocale, localizedDescription } from "../lib/locale.js";
import { accessSummary, fail, type Kind, type Manifest } from "@skillbrew/registry/v2";

export interface SearchOptions {
  limit?: string;
  page?: string;
  all?: boolean;
  lang?: string;
  source?: string;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number | null {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) return null;
  const n = Number.parseInt(raw, 10);
  return n >= 1 ? n : null;
}

function scoreSkill(skill: Skill, fullQuery: string, terms: string[]): number {
  const id = skill.id.toLowerCase();
  const name = skill.name.toLowerCase();
  const desc = skill.description.toLowerCase();
  const localized = [skill.descriptionKo, skill.descriptionJa, skill.descriptionZh]
    .filter((v): v is string => Boolean(v))
    .map((v) => v.toLowerCase());
  const tags = skill.tags.map((t) => t.toLowerCase());

  let score = 0;
  if (id === fullQuery || name === fullQuery) score += 1000;
  else if (id.includes(fullQuery) || name.includes(fullQuery)) score += 300;

  for (const term of terms) {
    if (id.includes(term)) score += 120;
    if (name.includes(term)) score += 100;
    if (tags.some((t) => t === term)) score += 90;
    else if (tags.some((t) => t.includes(term))) score += 50;
    if (localized.some((d) => d.includes(term))) score += 30;
    if (desc.includes(term)) score += 25;
  }
  return score;
}

export function asSkill(m:Manifest):Skill & {permissions?:string[]} {
  return {...m,permissions:accessSummary(m),name:m.title??m.id,tags:[m.kind,m.source],repoUrl:m.upstream??"https://skillbrew.slothprogrammer.cloud",
    files:Object.keys(m.hashes),contentHash:m.digest};
}
export function search(keywords:string[],data:Skill[],kind:Kind,opts:SearchOptions={}) {
  const limit=parsePositiveInt(opts.limit,10),page=parsePositiveInt(opts.page,1);
  if(!limit||!page||!Number.isSafeInteger(page*limit))fail("INPUT","Positive --limit and --page required");
  const terms=keywords.map(k=>k.trim().toLowerCase()).filter(Boolean);
  if(!terms.length)fail("INPUT","Enter search terms");
  const q=terms.join(" ");
  const sourceFilter=opts.source?.trim().toLowerCase();
  const matches=data.filter(s=>{
    if(sourceFilter&&s.source.toLowerCase()!==sourceFilter)return false;
    const fields=[s.id,s.name,s.description,s.descriptionKo,s.descriptionJa,s.descriptionZh,s.source,s.repoUrl,...s.tags].map(x=>x?.toLowerCase()??"");
    return terms.every(t=>fields.some(f=>f.includes(t)));
  }).map(skill=>({skill,score:scoreSkill(skill,q,terms)})).sort((a,b)=>b.score-a.score||
    (b.skill.stars??0)-(a.skill.stars??0)||a.skill.id.localeCompare(b.skill.id));
  const start=opts.all?0:(page-1)*limit;
  if(start&&start>=matches.length)fail("INPUT","Page out of range");
  const results=matches.slice(start,opts.all?undefined:start+limit).map(x=>x.skill);
  const end=start+results.length,total=matches.length;
  const lines=[q+" 검색 결과 "+total+"개 ("+(total?start+1:0)+"~"+end+"번 표시)"];
  for(const [i,s] of results.entries()){
    const loc=localizedDescription(s,detectLocale(opts.lang));
    lines.push((start+i+1)+". "+chalk.bold(s.id)+" "+s.version+" ["+s.source+"] "+s.targets.join(", "));
    if(loc)lines.push("  "+loc.label+" "+loc.text);
    lines.push("  EN "+s.description);
    if(s.repoUrl&&s.repoUrl.startsWith("https://"))lines.push("  Repo "+s.repoUrl);
    if("permissions" in s&&Array.isArray(s.permissions)&&s.permissions.length)lines.push("  Access "+s.permissions.join(", "));
  }
  if(end<total)lines.push((total-end)+" more: --page "+(page+1));
  return {data:{kind,total,start,results},text:lines.join("\n")};
}
