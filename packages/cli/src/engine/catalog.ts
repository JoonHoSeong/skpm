import { existsSync, readFileSync } from "node:fs";
import {
  type Channel, type Definition, Feed, type Manifest, type Published, keyOf, release, fail, verifyArtifact, sha, canonical,
} from "@skillbrew/registry/v2";
import { builtins } from "@skillbrew/registry/starter";
import { atomic, read, type Context } from "./transaction.js";
import { sources, type Source, type SourceEntry, localDefinition } from "./sources.js";
import { registryOrigin, requestBytes } from "./network.js";
export { builtins, registryOrigin, sources };
export { syncSource, detach } from "./sources.js";

export type Candidate={manifest:Manifest; published?:Published; builtin?:Definition; local?:SourceEntry;source?:Source};
const feedPath=".skpm/cache/releases.json";
const catalogCachePath=".skpm/cache/catalog.json";
const maxIndex=16*1024*1024;
export function cachedFeed(ctx:Context):Feed {
  const data=read(ctx.global,feedPath,maxIndex);
  return data?Feed.parse(JSON.parse(data.toString())):{schemaVersion:2,releases:[],withdrawn:[]};
}
export async function updateChannel(ctx:Context,save=true) {
  const data=await requestBytes(registryOrigin+"/api/registry",maxIndex);
  const feed=Feed.parse(JSON.parse(data.toString()));
  const old=cachedFeed(ctx);
  const known=new Map([...old.releases,...old.history??[]].map(r=>[keyOf(r)+"@"+r.version,r.digest]));
  for(const item of [...feed.releases,...feed.history??[]]) {
    const prior=known.get(keyOf(item)+"@"+item.version);
    if(prior&&prior!==item.digest)fail("VERIFY","Mutable release: "+keyOf(item));
  }
  if(save)atomic(ctx.global,feedPath,JSON.stringify(feed));
  return feed;
}
export async function updateStaticCatalog(ctx:Context,save=true):Promise<Manifest[]> {
  const data=await requestBytes(registryOrigin+"/catalog.json",maxIndex);
  const parsed=JSON.parse(data.toString()) as {items?:Manifest[]};
  if(!Array.isArray(parsed.items))fail("VERIFY","Invalid catalog.json response");
  if(save)atomic(ctx.global,catalogCachePath,data.toString());
  return parsed.items;
}
function staticCatalog(ctx?:Context):Manifest[] {
  if(ctx){
    const cached=read(ctx.global,catalogCachePath,maxIndex);
    if(cached){
      try{
        const parsed=JSON.parse(cached.toString()) as {items?:Manifest[]};
        if(Array.isArray(parsed.items))return parsed.items;
      }catch{}
    }
  }
  for(const u of [new URL("./catalog.json",import.meta.url),new URL("../catalog.json",import.meta.url),new URL("../../../registry/catalog.json",import.meta.url)]){
    if(!existsSync(u))continue;
    try{return (JSON.parse(readFileSync(u,"utf8")) as {items?:Manifest[]}).items??[]}catch{}
  }
  return [];
}
export function catalog(ctx:Context,channel:Channel,feed=cachedFeed(ctx)) {
  const items=new Map<string,Candidate>();
  for(const manifest of staticCatalog(ctx))items.set(keyOf(manifest),{manifest});
  for(const builtin of builtins)items.set(keyOf(builtin),{manifest:release(builtin),builtin});
  for(const source of sources(ctx))for(const local of source.entries)
    items.set(keyOf(local.manifest),{manifest:local.manifest,source,local});
  for(const ch of new Set<Channel>(["stable",channel])){
    for(const b of feed.withdrawn.filter(b=>b.channel===ch))items.delete(b.key);
    for(const published of feed.releases.filter(r=>r.channel===ch)){
      const k=keyOf(published);
      // A newly published release must not replace a user-registered source.
      if(items.get(k)?.source)continue;
      items.set(k,{manifest:published,published});
    }
  }
  return [...items.values()];
}
export async function materialize(ctx:Context,candidate:Candidate,opts:{offline?:boolean;dryRun?:boolean}={}):Promise<Definition>{
  const {manifest:m,builtin,source,local,published}=candidate;
  if(builtin)return verifyArtifact(m,builtin);
  if(source?.path&&local)return verifyArtifact(m,localDefinition(source.path,local));
  const cache=".skpm/cache/artifacts/"+sha(canonical([keyOf(m),m.version,m.targets,m.digest]))+".json";
  const cached=read(ctx.global,cache);
  if(cached)return verifyArtifact(m,JSON.parse(cached.toString()));
  if(opts.offline)fail("OFFLINE","Uncached artifact: "+keyOf(m),"Allow network to verify the pinned artifact");
  if(!published&&!source)fail("CONFLICT","Not published: "+keyOf(m),
    "The hosted catalog has no release for this item yet. Publish it from the web admin (import → publish), "+
    "or add its repository as a local source: skillbrew source add <name> --path <dir>");
  const url=published?registryOrigin+published.url:new URL(m.digest+".json",source!.url).href;
  const data=await requestBytes(url,2*1024*1024);
  const def=verifyArtifact(m,JSON.parse(data.toString()));
  if(!opts.dryRun)atomic(ctx.global,cache,JSON.stringify(def));
  return def;
}
