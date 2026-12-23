import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  canonical, checkPath, cliVersion, Definition, fail, frontMatter, Hash, Id, keyOf, Kind, Manifest, maxFile, maxFiles,
  mcpTargets, normalizeId, parseAgent, portableAgents, release, sha, SUPPORTED_TARGETS, Trust, Version, z,
} from "@skillbrew/registry/v2";
import { atomic, checked, read, type Context } from "./transaction.js";
import { github, requestBytes } from "./network.js";

const GitIndex=z.object({schemaVersion:z.literal(2),packages:z.array(Manifest).max(5000)}).strict();
const pinned=z.string().regex(/^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/[a-f0-9]{40}\/(?:[\w-]+\/)*index\.json$/);
const FileMap=z.record(z.string(),z.string());
const LocalEntry=z.object({manifest:Manifest,paths:FileMap.optional(),pointer:z.string().optional()});
const Source=z.object({
  name:Id,path:z.string().optional(),url:pinned.optional(),checksum:Hash.optional(),
  entries:z.array(LocalEntry),updatedAt:z.string(),skipped:z.array(z.string()),
});
export type Source=z.infer<typeof Source>;
export type SourceEntry=z.infer<typeof LocalEntry>;
const base=".skpm/sources";
const filename=(id:string)=>base+"/"+Id.parse(id)+".json";
export function sources(ctx:Context) {
  if(!lstatSync(checked(ctx.global,base,true),{throwIfNoEntry:false}))return [];
  return readdirSync(join(ctx.global,base)).filter(f=>f.endsWith(".json")).map(f=>{
    const data=read(ctx.global,filename(f.slice(0,-5)),16*1024*1024);
    const s=Source.parse(JSON.parse(data!.toString()));
    if(f!==s.name+".json")fail("VERIFY","Source identity mismatch");
    return s;
  });
}
export function detach(ctx:Context,name:string,dryRun=false) {
  const old=read(ctx.global,filename(name),16*1024*1024);
  if(!old)fail("INPUT","No source: "+name);
  if(!dryRun)atomic(ctx.global,filename(name),null);
  return {name,detached:!dryRun,installations:"preserved"};
}
function names(root:string,dir:string,recursive=false):string[] {
  const path=checked(root,dir,true);
  if(!lstatSync(path,{throwIfNoEntry:false}))return [];
  if(dir.split("/").length>12)fail("VERIFY","Source nesting limit");
  const list=readdirSync(path,{withFileTypes:true});
  if(list.length>5000)fail("VERIFY","Too many source files");
  return list.flatMap(entry=>{
    if(entry.name.startsWith("."))return [];
    const p=dir+"/"+entry.name;
    if(entry.isSymbolicLink())fail("VERIFY","Symbolic source path "+p);
    if(recursive&&(entry.isDirectory()?entry.name==="__pycache__":/\.py[co]$/.test(entry.name)))return [];
    return recursive&&entry.isDirectory()?names(root,p,true):[p];
  });
}
function body(root:string,rel:string) {
  const bytes=read(root,checkPath(rel),maxFile);
  if(!bytes)fail("VERIFY","Missing "+rel);
  return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
}
function getNotice(root:string) {
  const text=read(root,"LICENSE",maxFile)?.toString()??"";
  if(!/MIT License/i.test(text)||!text.includes("Permission is hereby granted"))fail("TRUST","Expected MIT LICENSE or explicit package definitions");
  return {text,author:/Copyright.*?\d{4}\s+([^\n]+)/i.exec(text)?.[1]?.trim()??"See LICENSE"};
}
function configSpec(kind:Kind,input:unknown) {
  if(kind!=="mcp")return Trust.parse(input);
  const data=z.record(z.unknown()).parse(input);
  if(data.type!==undefined){
    if(data.transport!==undefined&&data.type!==data.transport)fail("VERIFY","Conflicting MCP transport");
    data.transport=data.type;
    delete data.type;
  }
  if(data.env!==undefined&&!Array.isArray(data.env)){
    const env=z.record(z.string()).parse(data.env);
    if(Object.entries(env).some(([key,value])=>value!=="${"+key+"}"))
      fail("TRUST","Only matching environment placeholders are supported");
    data.env=Object.keys(env);
  }
  const spec=Trust.parse(data);
  if(spec.url ? spec.command||spec.args.length||spec.env.length||spec.transport==="stdio"
              : spec.transport&&spec.transport!=="stdio")
    fail("VERIFY","Incompatible MCP transport settings");
  return spec;
}
function scan(root:string,source:string,previous:Source|undefined) {
  const skipped:string[]=[],entries:SourceEntry[]=[];
  const defs=names(root,"packages").filter(f=>f.endsWith(".json"));
  for(const pointer of defs){
    const def=Definition.parse(JSON.parse(body(root,pointer)));
    if(def.source!==source)fail("VERIFY","Source must match "+source);
    entries.push({manifest:release(def),pointer});
  }
  const dirs=["agents","skills","rules","commands","hooks","mcp-configs"];
  const structured=dirs.some(dir=>lstatSync(join(root,dir),{throwIfNoEntry:false}));
  let skillDirs=names(root,"skills");
  if(!structured&&!entries.length){
    const children=readdirSync(root,{withFileTypes:true});
    if(children.length>5000)fail("VERIFY","Too many source files");
    skillDirs=children.filter(d=>d.isDirectory()&&!d.name.startsWith(".")&&
      lstatSync(join(root,d.name,"SKILL.md"),{throwIfNoEntry:false})?.isFile()).map(d=>d.name);
  }
  if(!skillDirs.length&&!structured) {
    if(!entries.length)fail("INPUT","No package roots");
    return {entries,skipped};
  }
  const {text,author}=getNotice(root);
  function add(kind:Kind,id:string,paths:Record<string,string>,description:string,permissions:string[]=[],generated?:Record<string,string>,pointer?:string,portableAgent=false){
    const files:Record<string,string>={...generated};
    for(const [k,v] of Object.entries(paths))files[k]=body(root,v);
    if(files.LICENSE&&files.LICENSE!==text)fail("TRUST","Review package license");
    files.LICENSE=text;
    const revision=sha(canonical(files));
    const old=previous?.entries.find(e=>e.manifest.kind===kind&&e.manifest.id===id)?.manifest;
    const [a,b,c]=(old?.version??"1.0.0").split(".");
    const targets=kind==="skill"?SUPPORTED_TARGETS:portableAgent?portableAgents:kind==="mcp"?mcpTargets:["claude"];
    const changed=old&&(revision!==old.revision||canonical(old.targets)!==canonical(targets));
    const version=changed?Version.parse([a,b,Number(c)+1].join(".")):old?.version??"1.0.0";
    const def=Definition.parse({kind,source,id,version,description,author,license:"MIT",permissions,
      upstream:/Affaan Mustafa/i.test(text)?"https://github.com/affaan-m/ECC":undefined,
      targets,files,revision,minCli:old&&!changed?old.minCli:cliVersion});
    entries.push({manifest:release(def),paths:{...paths,LICENSE:"LICENSE"},pointer});
  }
  const attempt=(name:string,fn:()=>void)=>{
    try{fn()}catch(e){skipped.push(name+" "+(e instanceof z.ZodError?"invalid metadata":String(e).slice(0,140)))}
  };
  for(const dir of skillDirs){
    if(!lstatSync(join(root,dir))?.isDirectory())continue;
    attempt(dir,()=>{
      const id=normalizeId(basename(dir));
      const paths=names(root,dir,true).filter(p=>lstatSync(join(root,p)).isFile());
      if(paths.length>maxFiles||paths.some(p=>/\/(?:license|notice)(\..*)?$/i.test(p)))fail("TRUST","Review resources and licenses");
      const {fields}=frontMatter(body(root,dir+"/SKILL.md"));
      if(fields.name!==id||typeof fields.description!=="string")fail("VERIFY","Skill metadata mismatch");
      add("skill",id,Object.fromEntries(paths.map(p=>[p.slice(dir.length+1),p])),fields.description);
    });
  }
  for(const kind of ["agent","rule","command"] as const){
    const dir=kind+"s";
    for(const f of names(root,dir,kind==="rule").filter(f=>f.endsWith(".md")&&!f.endsWith("/README.md")))attempt(f,()=>{
      const content=body(root,f), id=normalizeId(f.slice(dir.length+1));
      const a=kind==="agent"?parseAgent(content):undefined;
      if(a&&a.name!==id)fail("VERIFY","Agent identity mismatch");
      add(kind,id,{[kind.toUpperCase()+".md"]:f},a?.description??content.match(/^# (.+)$/m)?.[1]??id,a?.tools.map(x=>"allow:"+x),
        undefined,undefined,!!a&&!a.restricted&&!a.skills.length&&!a.extra.length&&(!a.model||a.model==="inherit"));
    });
  }
  for(const [kind,path] of [["hook","hooks/hooks.json"],["mcp","mcp-configs/mcp-servers.json"]] as const) {
    if(!lstatSync(join(root,path),{throwIfNoEntry:false}))continue;
    const data=JSON.parse(body(root,path));
    for(const [id,config] of Object.entries(kind==="mcp"?data.mcpServers:data.hooks)) {
      attempt(path+"#"+id,()=>{
        const spec=configSpec(kind,config);
        add(kind,normalizeId(id),{},id,[],{[kind+".json"]:canonical(spec)},path+"#"+id);
      });
    }
  }
  return {entries,skipped};
}
export function localDefinition(root:string,e:SourceEntry) {
  if(!e.paths) return Definition.parse(JSON.parse(body(root,e.pointer!)));
  const files=Object.fromEntries(Object.entries(e.paths).map(([name,path])=>[name,body(root,path)]));
  if(e.pointer){
    const [path,id]=e.pointer.split("#");
    const json=JSON.parse(body(root,path));
    files[e.manifest.kind+".json"]=canonical(configSpec(e.manifest.kind,(e.manifest.kind==="mcp"?json.mcpServers:json.hooks)[id]));
  }
  const {hashes,variants,schemaVersion,adapter,digest,agent,...meta}=e.manifest;
  return Definition.parse({...meta,files});
}
export type SourceOptions={path?:string;url?:string;checksum?:string;dryRun?:boolean;offline?:boolean};
export async function syncSource(ctx:Context,name:string,opts:SourceOptions={}) {
  Id.parse(name);
  if(["legacy","skillbrew","ecc"].includes(name))fail("INPUT","Reserved source name");
  const old=sources(ctx).find(s=>s.name===name);
  if(opts.url&&opts.path)fail("INPUT","Choose path or URL");
  if(old && (opts.url||opts.path))fail("CONFLICT","Detach the old source first");
  const path=opts.path?realpathSync(resolve(opts.path)):old?.path;
  const url=opts.url??old?.url,checksum=opts.checksum??old?.checksum;
  let entries:SourceEntry[],skipped:string[]=[];
  if(path) {
    if(!lstatSync(path).isDirectory()||realpathSync(path)!==path)fail("VERIFY","Invalid source directory");
    ({entries,skipped}=scan(path,name,old));
  }else{
    if(!url||!checksum||!url.startsWith(github+"/"))fail("TRUST","Pin a raw GitHub commit and trusted --checksum");
    pinned.parse(url);Hash.parse(checksum);
    if(opts.offline)fail("OFFLINE","Source refresh requires network");
    const bytes=await requestBytes(url,16*1024*1024);
    if(sha(bytes)!==checksum)fail("VERIFY","Source index hash mismatch");
    entries=GitIndex.parse(JSON.parse(bytes.toString())).packages.map(manifest=>({manifest}));
  }
  const key=(e:SourceEntry)=>keyOf(e.manifest);
  const before=new Map(old?.entries.map(e=>[key(e),e.manifest]));
  const added:string[]=[],changed:string[]=[],unchanged:string[]=[];
  const seen=new Set<string>();
  for(const e of entries) {
    const k=key(e),prev=before.get(k);
    if(e.manifest.source!==name||seen.has(k))fail("CONFLICT","Source collision "+k);
    seen.add(k);
    if(prev?.version===e.manifest.version&&prev.digest!==e.manifest.digest)fail("VERIFY","Immutable source changed "+k);
    (prev?(prev.digest===e.manifest.digest?unchanged:changed):added).push(k);
  }
  const removed=[...before.keys()].filter(k=>!seen.has(k));
  if(!opts.dryRun){
    const next=JSON.stringify(Source.parse({name,url,checksum,path,entries,skipped,updatedAt:new Date().toISOString()}));
    if(Buffer.byteLength(next)>16*1024*1024)fail("VERIFY","Source metadata too large");
    atomic(ctx.global,filename(name),next);
  }
  return {name,added,changed,unchanged,removed,skipped};
}
