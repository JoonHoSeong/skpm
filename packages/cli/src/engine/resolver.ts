import { metaDefinition } from "@skillbrew/registry/starter";
import { scanManifest, type Skill } from "@skillbrew/registry";
import {
  eccUpstream, mappedLegacy, canonical, fail, keyOf, Problem, selectPackage, sha, skillBase,
  release, type Channel, type Feed, type Manifest, type Target,
} from "@skillbrew/registry/v2";
import { activeRegistry, shippedRegistry, matches, DEFAULT_URL, getSkillFiles, type ReadOptions } from "../lib/remote.js";
import { readMetaSkillTemplate } from "../commands/init.js";
import { suggestSkillIds } from "../commands/add.js";
import { inspect, type Context } from "./transaction.js";
import { fromDefinition, type Resolve, type Operation, type Material } from "./planner.js";
import { catalog, materialize, type Candidate, cachedFeed, updateChannel } from "./catalog.js";
import type { Entry } from "./state.js";

export function bundledMeta() {
  return metaDefinition(readMetaSkillTemplate());
}
function legacyPublisher(url:string,skill:Skill) {
  return sha(canonical([url,skill.source,skill.repoUrl,skill.sourcePath]));
}
function originalTree(ctx:Context,op:Operation,prior:Entry,record:Skill) {
  if(prior.publisher)return prior.publisher===legacyPublisher(DEFAULT_URL,record);
  if(prior.adapter!=="0.0.0"||!record.contentHash||record.files.length!==prior.files.length)return false;
  const bytes=new Map<string,Buffer>();
  for(const rel of record.files){
    const path=[prior.base,prior.id,rel].join("/");
    if(!prior.files.includes(path))return false;
    const data=inspect(ctx,op.scope,path);
    if(!data)return false;
    bytes.set(rel,data);
  }
  return matches(bytes,record.contentHash);
}
function baseFor(op:Operation,prior?:Entry){
  return !op.relocate&&prior&&prior.kind==="skill"?prior.base:op.dir??skillBase(op.target,op.scope);
}
async function legacyPackage(op:Operation,prior:Entry|undefined,url:string,skill:Skill,options:ReadOptions):Promise<Material>{
  if(op.target==="hermes"&&op.scope!=="global")fail("UNSUPPORTED","Hermes requires --global");
  const base=baseFor(op,prior);
  if(!base)fail("INPUT","custom requires --dir");
  const warnings=["Legacy source: "+skill.repoUrl];
  if(!skill.targets.includes(op.target)&&op.target!=="custom"){
    if(!skill.files.includes("SKILL.md"))fail("UNSUPPORTED","No portable SKILL.md");
    warnings.push("Portable path only. Check tool support.");
  }
  const files=await getSkillFiles(url,skill,options);
  const digests=Object.fromEntries([...files.entries()].map(([p,b])=>[p,sha(b)]));
  const trust:string[]=[];
  if(url!==DEFAULT_URL)trust.push("Third-party registry: "+url);
  for(const [p,content] of files) {
    if(!/\.(md|txt|png|jpeg|jpg|webp|gif|json|svg|csv|ya?ml|toml|rst)$/i.test(p)&&!/^LICENSE|^NOTICE/.test(p) ||
      content.toString("utf8",0,2)==="#!" || p==="SKILL.md"&&/^(?:allowed-tools|hooks):/m.test(content.toString()))
      trust.push("Review executable or privileged resource: "+p);
  }
  return {source:"legacy",kind:"skill",id:skill.id,version:skill.version,base,
    revision:skill.contentHash??sha(canonical(digests)),digest:sha(canonical(digests)),warnings,trust,
    publisher:legacyPublisher(url,skill),permissions:[],dependencies:[],
    next:"Restart the agent session and verify discovery",notes:"",
    files:Object.fromEntries([...files].map(([p,b])=>[[base,skill.id,p].join("/"),b]))};
}

export type ResolveOptions=ReadOptions&{feed?:Feed;online?:boolean};
export function createResolver(ctx:Context,options:ResolveOptions={}) {
  let legacy:ReturnType<typeof activeRegistry>|undefined;
  let latest:Promise<Feed>|undefined;
  let feedVerified=Boolean(options.feed);
  const entries=new Map<Channel,Candidate[]>();
  const registry=()=>legacy??=activeRegistry(options);
  async function getFeed() {
    if(options.feed)return options.feed;
    const cached=cachedFeed(ctx);
    if(options.offline || process.env.SKILLBREW_NO_HOSTED==="1")return cached;
    try{
      const feed=await updateChannel(ctx,!options.dryRun);
      feedVerified=true;
      return feed;
    }
    catch(err){
      if(!(err instanceof Problem)||err.code!=="OFFLINE"||options.online)throw err;
      if(cached.releases.length||cached.withdrawn.length)fail("OFFLINE","Cannot revalidate hosted releases","Review local cache explicitly with --offline");
      return cached;
    }
  }
  async function list(channel:Channel="stable"){
    if(!entries.has(channel))entries.set(channel,catalog(ctx,channel,await (latest??=getFeed())));
    const list=entries.get(channel)!;
    const key="skillbrew:skill:skillbrew";
    if(!list.some(i=>keyOf(i.manifest)===key)&&!(await latest!).withdrawn.some(w=>w.key===key&&(w.channel==="stable"||w.channel===channel))){
      const builtin=bundledMeta();
      list.push({builtin,manifest:release(builtin)});
    }
    return list;
  }
  const resolve:Resolve=async(op,prior)=>{
    const channel=op.channel??"stable";
    const items=await list(channel);
    const feed=await latest!;
    const name=op.ref.split(":").at(-1)!;
    const scoped=op.ref.includes(":");
    const legacy=op.kind==="skill"&&(!scoped||op.ref.startsWith("legacy:"))?shippedRegistry().skills.find(s=>s.id===name):undefined;
    const mapped=legacy&&mappedLegacy(legacy);
    const replacement=mapped&&items.find(x=>keyOf(x.manifest)===mapped&&x.manifest.upstream===eccUpstream);
    const candidates=items.filter(x=>x.manifest.kind===op.kind&&x.manifest.id===name&&(!scoped||keyOf(x.manifest)===op.ref));
    if(replacement&&!candidates.includes(replacement))candidates.push(replacement);
    if(!scoped&&legacy&&candidates.some(c=>c!==replacement))fail("INPUT","Choose: legacy:skill:"+name+", "+candidates.map(c=>keyOf(c.manifest)).join(", "));
    const relevant=feed.withdrawn.filter(w=>(w.channel===channel||w.channel==="stable"&&channel==="beta")&&
      (w.key===op.ref||w.key===mapped||!scoped&&w.key.endsWith(":"+op.kind+":"+name)));
    if(relevant.some(w=>w.version===op.pin)||relevant.length&&!candidates.length)fail("VERIFY","Distribution stopped: "+name,"Review the channel and choose an approved version");
    let candidate:Candidate|undefined;
    if(candidates.length){
      const found=selectPackage(candidates.map(x=>x.manifest),replacement?keyOf(replacement.manifest):op.ref,op.kind);
      candidate=candidates.find(x=>x.manifest===found);
    }
    if(candidate?.published&&op.pin&&op.pin!==candidate.manifest.version&&prior?.version!==op.pin){
      const exact=feed.history?.find(p=>p.channel===candidate?.published?.channel&&keyOf(p)===keyOf(candidate!.manifest)&&p.version===op.pin);
      if(!exact)fail("CONFLICT","Unavailable pin: "+op.pin);
      candidate={manifest:exact,published:exact};
    }
    const isMeta=name==="skillbrew"&&op.kind==="skill"&&(!scoped||op.ref==="skillbrew:skill:skillbrew");
    if(isMeta&&!candidate)return fromDefinition(bundledMeta(),op,baseFor(op,prior));
    if(!candidate&&op.kind==="skill"&&(!scoped||op.ref.startsWith("legacy:"))){
      const {url,registry:reg}=await registry();
      const skill=reg.skills.find(s=>s.id===name);
      if(!skill)fail("INPUT","Unknown skill: "+name,"Suggested: "+suggestSkillIds(name,reg.skills).join(", "));
      return legacyPackage(op,prior,url,skill,options);
    }
    if(!candidate)fail("INPUT","No registered "+op.kind+" "+op.ref);
    if(replacement&&legacy&&prior?.source==="legacy"&&!originalTree(ctx,op,prior,legacy))
      fail("VERIFY","Unverified legacy origin for "+name,"Review source and files before choosing an explicit replacement");
    const def=await materialize(ctx,candidate,{...options,feedVerified});
    const out=fromDefinition(def,op,op.kind==="skill"?baseFor(op,prior):undefined,candidate.published?.publisher);
    if(replacement&&legacy){
      out.replaces=op.ref;
      out.warnings.push("Mapped "+legacy.repoUrl+" "+legacy.sourcePath+" to "+mapped);
      if(prior?.source==="legacy"||op.ref.startsWith("legacy:"))out.trust.push("Review legacy publisher and source mapping: "+legacy.sourcePath+" -> "+mapped);
    }
    if(candidate.githubFiles){
      const scan=scanManifest(def.files);
      const rules=[...new Set(scan.findings.map(f=>f.patternId))].join(", ");
      if(scan.verdict==="blocked")fail("VERIFY","Security scan blocked "+keyOf(def)+": "+rules,
        "Review the source before choosing another release");
      if(scan.verdict==="review")out.warnings.push("Review upstream instructions: "+rules);
      out.trust.push("Verified upstream files: "+def.upstream+" "+out.digest);
    }
    if(candidate.source)out.trust.push("External instructions: "+candidate.source.name+" "+out.digest);
    if(candidate.published&&candidate.published.publisher!==prior?.publisher)
      out.warnings.push("Published by "+candidate.published.publisher);
    if(op.pin&&prior?.version===op.pin&&prior.version!==out.version)out.warnings.push("Pinned version differs from channel");
    return out;
  };
  async function visibleLegacy(channel:Channel){
    const [items,{registry:reg}]=await Promise.all([list(channel),registry()]);
    const feed=await latest!;
    const covered=new Set(items.filter(m=>m.manifest.upstream===eccUpstream).map(m=>keyOf(m.manifest)));
    for(const w of feed.withdrawn)if(w.channel===channel||w.channel==="stable")covered.add(w.key);
    return reg.skills.filter(s=>!covered.has(mappedLegacy(s)??""));
  }
  return {resolve,list,registry,visibleLegacy};
}
