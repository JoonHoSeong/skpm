import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import {
  type Channel, type Definition, Feed, compareVersion, Version, Metadata, maxFile, maxFiles, maxTotal, type Manifest, type Published, keyOf, release, fail, verifyArtifact, sha, canonical, normalizeId, Trust,
} from "@skillbrew/registry/v2";
import { isPinnedRevision } from "@skillbrew/registry";
import { builtins } from "@skillbrew/registry/starter";
import { atomic, read, type Context } from "./transaction.js";
import { sources, type Source, type SourceEntry, localDefinition } from "./sources.js";
import { github, registryOrigin, requestBytes, requestBytesConditional, registryV3Origin, fetchAllV3Pages } from "./network.js";
export { builtins, registryOrigin, sources, registryV3Origin };
export { syncSource, detach } from "./sources.js";

export type Candidate={manifest:Manifest; githubFiles?:Record<string,string>; published?:Published; builtin?:Definition; local?:SourceEntry;source?:Source};
type V3Release = {
  channel: string;
  url: string;
  publisher: string;
  publishedAt: string;
  previous: string | null;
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
  schemaVersion: 2;
  digest: string;
  adapter: string;
  hashes: { [key: string]: string };
  variants: { [key: string]: { [key: string]: string } };
}

const feedPath=".skpm/cache/releases.json";
const feedMetaPath=".skpm/cache/releases.meta.json";
const catalogCachePath=".skpm/cache/catalog.json";
const maxIndex=16*1024*1024;
export interface FeedCacheMeta { etag?: string; fetchedAt: number }
export function cachedFeedMeta(ctx:Context):FeedCacheMeta|undefined {
  const data=read(ctx.global,feedMetaPath,4096);
  if(!data)return undefined;
  try{
    const parsed=JSON.parse(data.toString()) as FeedCacheMeta;
    return typeof parsed?.fetchedAt==="number"?parsed:undefined;
  }catch{return undefined}
}
export function cachedFeed(ctx:Context):Feed {
  const data=read(ctx.global,feedPath,maxIndex);
  return data?Feed.parse(JSON.parse(data.toString())):{schemaVersion:2,releases:[],withdrawn:[]};
}
export async function updateChannel(ctx:Context,save=true) {
  const hasCached=Boolean(read(ctx.global,feedPath,maxIndex));
  const priorMeta=hasCached?cachedFeedMeta(ctx):undefined;
  const res=await requestBytesConditional(registryOrigin+"/api/registry",maxIndex,priorMeta?.etag);
  if(res.notModified && hasCached){
    if(save)atomic(ctx.global,feedMetaPath,JSON.stringify({etag:res.etag,fetchedAt:Date.now()}));
    return cachedFeed(ctx);
  }
  if(res.notModified)fail("OFFLINE","Unexpected 304 without cached feed");
  const feed=Feed.parse(JSON.parse(res.data.toString()));
  const old=cachedFeed(ctx);
  const known=new Map([...old.releases,...old.history??[]].map(r=>[keyOf(r)+"@"+r.version,r.digest]));
  for(const item of [...feed.releases,...feed.history??[]]) {
    const prior=known.get(keyOf(item)+"@"+item.version);
    if(prior&&prior!==item.digest)fail("VERIFY","Mutable release: "+keyOf(item));
  }
  if(save){
    atomic(ctx.global,feedPath,JSON.stringify(feed));
    atomic(ctx.global,feedMetaPath,JSON.stringify({etag:res.etag,fetchedAt:Date.now()}));
  }
  return feed;
}
export async function updateStaticCatalog(ctx:Context,save=true):Promise<Manifest[]> {
  const data=await requestBytes(registryOrigin+"/catalog.json",maxIndex);
  const parsed=JSON.parse(data.toString()) as {items?:Manifest[]};
  if(!Array.isArray(parsed.items))fail("VERIFY","Invalid catalog.json response");
  if(save)atomic(ctx.global,catalogCachePath,data.toString());
  return parsed.items;
}
let bundledCache: { path: string; mtimeMs: number; size: number; items: Manifest[] } | undefined;
function bundledCatalog():Manifest[] {
  for(const u of [
    new URL("./catalog.json.gz",import.meta.url),
    new URL("../catalog.json.gz",import.meta.url),
    new URL("./catalog.json",import.meta.url),
    new URL("../catalog.json",import.meta.url),
    new URL("../../../registry/catalog.json",import.meta.url),
  ]){
    const p=fileURLToPath(u);
    if(!existsSync(p))continue;
    try{
      const st=statSync(p);
      if(bundledCache && bundledCache.path===p && bundledCache.mtimeMs===st.mtimeMs && bundledCache.size===st.size){
        return bundledCache.items;
      }
      const raw=p.endsWith(".gz")?gunzipSync(readFileSync(p)).toString("utf8"):readFileSync(p,"utf8");
      const data=JSON.parse(raw) as {items?:Manifest[]};
      if(Array.isArray(data.items)){
        bundledCache={path:p,mtimeMs:st.mtimeMs,size:st.size,items:data.items};
        return data.items;
      }
    }catch{}
  }
  return [];
}
function githubFiles(m:Manifest & {licensePath?:string}):Candidate["githubFiles"] {
  if(m.kind==="mcp"){
    if(Object.keys(m.variants).length || !m.hashes["mcp.json"] || !m.hashes.LICENSE)return;
    const match=/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/blob\/([\w.-]+)\/((?:[\w.-]+\/)*\.?mcp\.json)$/.exec(m.upstream??"");
    if(!match || match[0].split("/").some(part=>part==="."||part===".."))return;
    const [,repo,ref,path]=match;
    if(!isPinnedRevision(ref))return;
    const root=github+"/"+repo+"/"+ref+"/";
    const prefix=path.includes("/")?path.slice(0,path.lastIndexOf("/")+1):"";
    const license=m.licensePath??"LICENSE";
    if(license!=="LICENSE" && (!license.startsWith(prefix) || !/^LICENSE(?:\.md|\.txt)?$/i.test(license.slice(prefix.length))))return;
    return {"mcp.json":root+path,LICENSE:root+license};
  }
  if(m.kind!=="skill" || Object.keys(m.variants).length || !m.hashes["SKILL.md"] || !m.hashes.LICENSE)return;
  const match=/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/blob\/([\w.-]+)\/((?:[\w.-]+\/)*SKILL\.md)$/.exec(m.upstream??"");
  if(!match || match[0].split("/").some(part=>part==="."||part===".."))return;
  const [,repo,ref,path]=match;
  if(!isPinnedRevision(ref))return;
  const root=github+"/"+repo+"/"+ref+"/";
  const prefix=path.slice(0,-"SKILL.md".length);
  const folder=root+prefix;
  const license=m.licensePath??"LICENSE";
  if(license!=="LICENSE" && (!license.startsWith(prefix) || !/^LICENSE(?:\.md|\.txt)?$/i.test(license.slice(prefix.length))))return;
  const names=Object.keys(m.hashes);
  if(names.length>maxFiles || names.some(name=>name!=="LICENSE" &&
    (!/^(?:[\w.-]+\/)*[\w.-]+\.md$/i.test(name)||name.split("/").some(part=>part==="."||part===".."))))return;
  return Object.fromEntries(names.map(name=>[name,name==="LICENSE"?root+license:folder+name]));
}

export function installRoute(item:Candidate) {
  if(item.builtin)return "builtin";
  if(item.source)return "source";
  if(item.published)return "published";
  return item.githubFiles?"github":"catalog";
}

export function catalog(ctx:Context,channel:Channel,feed=cachedFeed(ctx)) {
  const items=new Map<string,Candidate>();
  const bundled=bundledCatalog();
  const cached=read(ctx.global,catalogCachePath,maxIndex);
  let manifests=bundled;
  if(cached){
    try{
      const data=JSON.parse(cached.toString());
      if(Array.isArray(data.items))manifests=data.items;
    }catch{ /* Ignore a corrupt discovery cache. */ }
  }
  // A cached search index cannot nominate new upstream URLs or trusted hashes.
  const originals=manifests===bundled?undefined:new Map(bundled.map(m=>[keyOf(m),m]));
  for(const entry of manifests){
    const key=keyOf(entry);
    const original=originals?originals.get(key):entry;
    const useBundled=original && (original.digest===entry.digest ||
      (Version.safeParse(entry.version).success && compareVersion(original.version,entry.version)>0));
    const manifest=useBundled ? original : entry;
    items.set(key,{manifest,githubFiles:manifest===original?githubFiles(manifest):undefined});
  }
  for(const builtin of builtins)items.set(keyOf(builtin),{manifest:release(builtin),builtin});
  for(const source of sources(ctx))for(const local of source.entries)
    items.set(keyOf(local.manifest),{manifest:local.manifest,source,local});
  for(const ch of new Set<Channel>(["stable",channel])){
    for(const b of feed.withdrawn.filter(b=>b.channel===ch))items.delete(b.key);
    for(const published of feed.releases.filter(r=>r.channel===ch)){
      const k=keyOf(published);
      if(items.get(k)?.source)continue;
      items.set(k,{manifest:published,published});
    }
  }
  return [...items.values()];
}
function normalizeGithubMcpSpec(rawText: string, expectedId: string): string {
  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  const servers = (parsed.mcpServers && typeof parsed.mcpServers === "object" && !Array.isArray(parsed.mcpServers)
    ? parsed.mcpServers
    : parsed) as Record<string, unknown>;
  const matchEntry = Object.entries(servers).find(([k]) => normalizeId(k) === expectedId);
  if (!matchEntry || !matchEntry[1] || typeof matchEntry[1] !== "object") {
    fail("VERIFY", "MCP entry not found in upstream file: " + expectedId);
  }
  const config = matchEntry[1] as { command?: string; args?: string[]; url?: string; type?: string; env?: Record<string, string> | string[] };
  const envKeys = Array.isArray(config.env) ? config.env : Object.keys(config.env ?? {});
  const spec = config.command
    ? Trust.parse({ command: config.command, args: config.args ?? [], env: envKeys, transport: "stdio" })
    : config.url?.startsWith("https://")
      ? Trust.parse({
          url: config.url,
          transport: config.type === "sse" ? "sse" : "http",
          env: envKeys,
        })
      : null;
  if (!spec) fail("VERIFY", "Unsupported MCP transport in upstream file: " + expectedId);
  return canonical(spec);
}

export async function materialize(ctx:Context,candidate:Candidate,opts:{offline?:boolean;dryRun?:boolean;feedVerified?:boolean}={}):Promise<Definition>{
  const {manifest:m,builtin,source,local,published}=candidate;
  if(builtin)return verifyArtifact(m,builtin);
  if(source?.path&&local)return verifyArtifact(m,localDefinition(source.path,local));
  const cache=".skpm/cache/artifacts/"+sha(canonical([keyOf(m),m.version,m.targets,m.digest]))+".json";
  const cached=read(ctx.global,cache);
  if(cached)return verifyArtifact(m,JSON.parse(cached.toString()));
  if(opts.offline)fail("OFFLINE","Uncached artifact: "+keyOf(m),"Allow network to verify the pinned artifact");
  if(candidate.githubFiles){
    if(!opts.feedVerified)fail("OFFLINE","Cannot revalidate distribution status","Retry with --online before downloading upstream files");
    const files:Record<string,string>={};
    const entries=Object.entries(candidate.githubFiles);
    let size=0;
    for(let i=0;i<entries.length;i+=4){
      const batch=await Promise.all(entries.slice(i,i+4).map(async ([path,url])=>{
        const bytes=await requestBytes(url,maxFile);
        size+=bytes.length;
        if(size>maxTotal)fail("VERIFY","Skill exceeds package size limit");
        const content=m.kind==="mcp" && path==="mcp.json"
          ? normalizeGithubMcpSpec(bytes.toString(),m.id)
          : bytes.toString();
        const actual=m.kind==="mcp" && path==="mcp.json" ? sha(content) : sha(bytes);
        if(actual!==m.hashes[path])fail("VERIFY","Upstream hash mismatch: "+path,
          "Refresh the catalog or choose a published version. No files installed.");
        return [path,content] as const;
      }));
      for(const [path,content] of batch)files[path]=content;
    }
    const def=verifyArtifact(m,{...Metadata.strip().parse(m),files});

    if(!opts.dryRun)atomic(ctx.global,cache,JSON.stringify(def));
    return def;
  }
  if(!published&&!source)fail("CONFLICT","Not published: "+keyOf(m),
    "The hosted catalog has no release for this item yet. Publish it from the web admin (import → publish), "+
    "or add its repository as a local source: skillbrew source add <name> --path <dir>");
  const url=published?registryOrigin+published.url:new URL(m.digest+".json",source!.url).href;
  const data=await requestBytes(url,2*1024*1024);
  const def=verifyArtifact(m,JSON.parse(data.toString()));
  if(!opts.dryRun)atomic(ctx.global,cache,JSON.stringify(def));
  return def;
}
export async function fetchV3Catalog(channel:Channel,limit=200,maxItems=Infinity):Promise<Array<{manifest:Manifest;published:Published}>> {
  const allReleases=await fetchAllV3Pages<any>(
    "/registry",
    {channel},
    limit,
    maxItems
  );
  return allReleases.map(m=>({
    manifest:m as Manifest,
    published:{...m,channel,digest:m.digest} as any
  }));
}
export async function fetchV3History(channel:Channel,limit=200,maxItems=Infinity):Promise<Array<{manifest:Manifest;published:Published}>> {
  const allReleases=await fetchAllV3Pages<any>(
    "/registry/history",
    {channel},
    limit,
    maxItems
  );
  return allReleases.map(m=>({
    manifest:m as Manifest,
    published:{...m,channel,digest:m.digest} as any
  }));
}
export async function fetchV3Withdrawn(channel:Channel,limit=200,maxItems=Infinity):Promise<Array<{key:string;channel:Channel;version:string}>> {
  return fetchAllV3Pages<{key:string;channel:Channel;version:string}>(
    "/registry/withdrawn",
    {channel},
    limit,
    maxItems
  );
}