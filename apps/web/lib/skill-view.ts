import { keyOf, type Feed, type Manifest } from "@skillbrew/registry/contracts";
import type { SkillCard } from "../components/SkillSearch";

export function homeSkills(base:SkillCard[],bundled:Manifest[],feed?:Feed){
  const active=new Map<string,SkillCard>();
  const covered=new Set<string>();
  function include(m:Manifest,updatedAt?:string){
    if(m.kind!=="skill")return;
    const id=keyOf(m);
    covered.add(id);
    active.set(id,{id,name:m.title??m.id,description:m.description,longDescription:m.notes,
      author:m.author,tags:[m.source,"skillbrew"],version:m.version,targets:m.targets,
      repoUrl:m.upstream??"https://skillbrew.slothprogrammer.cloud/catalog",updatedAt,
      isOfficial:m.source==="skillbrew",isFeatured:true});
  }
  for(const m of bundled)include(m);
  if(feed){
    for(const w of feed.withdrawn)if(w.channel==="stable"){active.delete(w.key);covered.add(w.key)}
    for(const m of feed.releases)if(m.channel==="stable")include(m,m.publishedAt);
  }
  return [...active.values(),...base.filter(s=>!s.mappedKey||!covered.has(s.mappedKey))];
}
export function customCommandDirectory(dir:string,global:boolean){
  const path=global?dir.replace(/^(?:~\/|\/|[a-z]:\/)/i,""):dir;
  return (!global||path!==dir)&&!!path&&path.split("/").every(p=>/^[a-z0-9_.][a-z0-9_.-]*$/i.test(p)&&
    !p.endsWith(".")&&!/^\.(?:ssh|aws|gnupg|env|skpm|git|npmrc)$/i.test(p));
}
