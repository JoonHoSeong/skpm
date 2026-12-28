import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { RegistrySchema, type Skill } from "@skillbrew/registry";
import { checkPaths, fail, sha, z } from "@skillbrew/registry/v2";
import { requestBytes } from "../engine/network.js";
import { atomic, context, read } from "../engine/transaction.js";

export type ReadOptions={offline?:boolean;dryRun?:boolean};
export const DEFAULT_URL="https://raw.githubusercontent.com/JoonHoSeong/skpm/main/packages/registry/registry.json";
const config=".skpm/config.json";
const cache=".skpm/cache/v2";
const indexPath=(url:string)=>cache+"/"+sha(url)+"/registry.json";
const maxIndex=24*1024*1024;
const load=(p:string)=>read(context().global,p,maxIndex);
function save(path:string,data:string|Buffer){atomic(context().global,path,data)}
function readConfig(){
  const bytes=load(config);
  return z.object({registryUrl:z.string().url().optional()}).passthrough().parse(bytes?JSON.parse(bytes.toString()):{});
}
export async function refresh(url=readConfig().registryUrl??DEFAULT_URL,opts:ReadOptions={}) {
  if(opts.offline)fail("OFFLINE","Registry refresh requires network");
  const bytes=await requestBytes(url,maxIndex);
  const registry=RegistrySchema.parse(JSON.parse(bytes.toString()));
  if(!opts.dryRun)save(indexPath(url),JSON.stringify(registry));
  return registry;
}
export function selectRegistry(url:string) {
  save(config,JSON.stringify({...readConfig(),registryUrl:url},null,2));
}
export function cachedRegistryInfo(){
  const url=readConfig().registryUrl??DEFAULT_URL;
  const bytes=load(indexPath(url));
  if(!bytes)return {url,cached:false};
  const reg=RegistrySchema.parse(JSON.parse(bytes.toString()));
  return {url,cached:true,updatedAt:reg.updatedAt,skillCount:reg.skills.length};
}
let snapshot:ReturnType<typeof RegistrySchema.parse>|undefined;
export function shippedRegistry(){
  if(snapshot)return snapshot;
  const candidates = import.meta.url.endsWith(".ts")
    ? [new URL("../../../registry/registry.json",import.meta.url)]
    : [new URL("./registry.json.gz",import.meta.url), new URL("./registry.json",import.meta.url)];
  for(const url of candidates){
    if(!existsSync(url))continue;
    const raw=url.pathname.endsWith(".gz")?gunzipSync(readFileSync(url)).toString("utf8"):readFileSync(url,"utf8");
    return snapshot=RegistrySchema.parse(JSON.parse(raw));
  }
  throw new Error("Bundled registry.json not found");
}
export async function activeRegistry(opts:ReadOptions={}) {
  const url=readConfig().registryUrl??DEFAULT_URL;
  const bytes=load(indexPath(url));
  if(!bytes&&opts.offline&&url===DEFAULT_URL){
    return {url,registry:shippedRegistry()};
  }
  const registry=bytes?RegistrySchema.parse(JSON.parse(bytes.toString())):await refresh(url,opts);
  return {url,registry};
}

// The original curated entries predate contentHash in the public registry.
const curated = new Map([
  ["code-reviewer", "508ec0967023fc6ef2b0c36c77afb479ca027321387a830011d3aa8098ab1441"],
  ["commit-crafter", "1616057e2f64349bf710de1692f9efb0a8709da91aad43980e89c63881cd8c7b"],
  ["ts-strict-guard", "3d41d2f4780324212b39424cd50e6f545c4826b6e12bd12ae5899092e713da70"],
]);


export function matches(files: Map<string, Buffer>, expected: string) {
  const hash = createHash("sha256");
  for (const rel of [...files.keys()].sort((a, b) => a.localeCompare(b, "en"))) {
    hash.update(rel + "\0").update(files.get(rel)!).update("\0");
  }
  return hash.digest("hex").slice(0, expected.length) === expected;
}


export async function getSkillFiles(url:string,skill:Skill,opts:ReadOptions={}) {
  const expected=skill.contentHash??(url===DEFAULT_URL?curated.get(skill.id):undefined);
  if(!expected||!/^(?:[a-f0-9]{16}|[a-f0-9]{64})$/.test(expected))fail("VERIFY",skill.id+": missing content hash");
  checkPaths(skill.files);
  if(skill.files.length>100)fail("VERIFY","Too many files");
  const dir=[cache,sha(url),skill.id,expected].join("/");
  const files=new Map<string,Buffer>();
  let size=0;
  for(const rel of skill.files){
    const data=load(dir+"/"+sha(rel));
    if(data){
      if((size+=data.length)>1024*1024)fail("VERIFY","Package too large");
      files.set(rel,data);
    }
  }
  if(files.size===skill.files.length&&matches(files,expected))return files;
  if(opts.offline)fail("OFFLINE","Skill unavailable offline: "+skill.id);
  files.clear();
  let remaining=1024*1024;
  for(const rel of skill.files){
    const path=rel.split("/").map(encodeURIComponent).join("/");
    const bytes=await requestBytes(new URL("skills/"+skill.id+"/"+path,url).href,remaining);
    remaining-=bytes.length;files.set(rel,bytes);
  }
  if(!matches(files,expected))fail("VERIFY",skill.id+": 파일 해시 불일치","skillbrew update");
  if(!opts.dryRun)for(const [rel,data] of files)save(dir+"/"+sha(rel),data);
  return files;
}
