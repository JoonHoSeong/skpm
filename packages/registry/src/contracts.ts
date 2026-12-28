import { z } from "zod";
import { TargetSchema } from "./schema";
export { z, TargetSchema };
export { SUPPORTED_TARGETS, GLOBAL_TARGET_PATHS, TARGET_PATHS } from "./schema";
export type { Target } from "./schema";

export const cliVersion = "0.3.10";
export const adapterVersion = "1.0.0";
export const kinds = ["skill","agent","rule","command","hook","mcp","bundle","profile"] as const;
export const Kind = z.enum(kinds);
export type Kind = z.infer<typeof Kind>;
export const Scope = z.enum(["project","global"]);
export type Scope = z.infer<typeof Scope>;
export const Channel = z.enum(["stable","beta"]);
export type Channel = z.infer<typeof Channel>;
export const Hash = z.string().regex(/^[0-9a-f]{64}$/);
export const Version = z.string().regex(/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/);
export const Id = z.string().max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).refine(s => !reserved(s));
export const normalizeId = (s:string) => Id.parse(s.replace(/\.(md|json|toml)$/i,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""));
export const Key = z.string().max(260).refine(s => {
  const [source,kind,id,...tail] = s.split(":");
  return !tail.length && Id.safeParse(source).success && Kind.safeParse(kind).success && Id.safeParse(id).success;
});
export const Dependency = z.string().refine(s => {
  const [key,version,...tail] = s.split("@");
  return !tail.length && Key.safeParse(key).success && Version.safeParse(version).success;
});
export const exitCodes = { PARTIAL:1, INPUT:2, CONFLICT:3, UNSUPPORTED:4, VERIFY:5, TRUST:6, OFFLINE:7, LOCKED:8 } as const;
export class Problem extends Error {
  constructor(public code:keyof typeof exitCodes, message:string, public next="") {super(message)}
}
export function fail(code:keyof typeof exitCodes, message:string, next?:string):never {
  throw new Problem(code,message,next);
}
export function compareVersion(a:string,b:string) {
  const right=Version.parse(b).split(".").map(Number);
  return Math.sign(Version.parse(a).split(".").map((v,i)=>Number(v)-right[i]).find(Boolean) ?? 0);
}
export interface Identity {source:string;kind:Kind;id:string}
export function keyOf(p:Identity) {return [p.source,p.kind,p.id].join(":")}
export function selectPackage<T extends Identity>(list:readonly T[], ref:string, kind:Kind):T {
  const found = list.filter(p=>p.kind===kind && (p.id===ref || keyOf(p)===ref));
  if(found.length!==1) fail("INPUT",found.length ? "Choose: "+found.map(keyOf).join(", ") : "Package not found: "+ref);
  return found[0];
}
export function resolveGraph<T extends Identity & {version:string;dependencies:string[]}>(roots:T[], available:T[]) {
  const ordered:T[]=[], active=new Set<string>(), done=new Map<string,string>();
  function visit(pkg:T) {
    const k=keyOf(pkg);
    if(active.has(k)) fail("CONFLICT","Dependency cycle: "+k);
    if(done.has(k)) {
      if(done.get(k)!==pkg.version) fail("CONFLICT","Version conflict: "+k);
      return;
    }
    active.add(k);
    for(const ref of pkg.dependencies) {
      const [key,v]=Dependency.parse(ref).split("@");
      const dep=available.find(p=>keyOf(p)===key && p.version===v);
      if(!dep) fail("CONFLICT","Missing dependency: "+ref);
      visit(dep);
    }
    active.delete(k); done.set(k,pkg.version); ordered.push(pkg);
  }
  roots.forEach(visit);
  return ordered;
}

function reserved(p:string) {
  return /^(?:(?:con|aux|prn|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)|\.git$|__proto__$|constructor$|prototype$)/i.test(p);
}
export function checkPath(p:string) {
  if(p.length>512 || p.split("/").some(v=>!v || v.length>240 || /[. ]$|[\\<>:"|?*\x00-\x1F\x7F]/.test(v) || reserved(v))) {
    fail("VERIFY","Unsafe path: "+JSON.stringify(p));
  }
  return p;
}
export const folded = (s:string) => s.normalize("NFC").toLowerCase();
export function checkPaths(names:string[]) {
  const seen=new Set<string>();
  const dirs=new Set<string>();
  for(const name of names) {
    const p=folded(checkPath(name));
    if(seen.has(p)||dirs.has(p)) fail("CONFLICT","Conflicting path: "+name);
    const parts=p.split("/");
    while(parts.length>1) {
      parts.pop(); const dir=parts.join("/");
      if(seen.has(dir)) fail("CONFLICT","File conflicts with directory: "+dir);
      dirs.add(dir);
    }
    seen.add(p);
  }
}
export const maxFile=512*1024, maxTotal=1024*1024, maxFiles=100;
export const safeName = z.string().min(1).max(512).refine(p=>{try{checkPath(p);return true}catch{return false}});
export const filesShape = z.record(safeName,z.string().max(maxFile)).superRefine((files,c)=>{
  const paths=Object.keys(files);
  if(paths.some(p=>/(?:^|\/)(?:\.env(?:\..*)?|\.ssh|\.aws|\.git|\.npmrc|\.netrc|\.skpm|\.skpm\.json|node_modules|id_rsa|id_ed25519)(?:\/|$)|\.(?:pem|key|p12)$/i.test(p)))
    c.addIssue({code:"custom",message:"Private or reserved file"});
  try{checkPaths(paths)} catch(e){c.addIssue({code:"custom",message:String(e)})}
  const sizes=Object.values(files).map(f=>new TextEncoder().encode(f).length);
  if(!paths.length || paths.length>maxFiles || sizes.some(n=>n>maxFile) || sizes.reduce((a,b)=>a+b,0)>maxTotal) c.addIssue({code:"custom",message:"File count or size limit"});
});
export const Metadata = z.object({
  source:Id, kind:Kind, id:Id, version:Version, revision:z.string().regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/),
  title:z.string().min(1).max(200).optional(), description:z.string().trim().min(1).max(2000),
  author:z.string().trim().min(1).max(128), license:z.string().trim().min(1).max(120),
  upstream:z.string().max(1024).url().refine(s=>{const url=new URL(s);return url.protocol==="https:"&&!url.username&&!url.password&&!url.search&&!url.hash}).optional(),
  targets:z.array(TargetSchema).min(1).max(30).refine(xs=>new Set(xs).size===xs.length),
  dependencies:z.array(Dependency).max(64).default([]),
  // Keep the digest of pre-0.3.7 definitions that omitted minCli stable.
  minCli:Version.default("0.3.6"), notes:z.string().max(4000).default(""),
  permissions:z.array(z.string().min(1).max(160)).max(64).default([]),
  requires:z.array(Id).max(40).default([]),
}).strict();
export const Definition = Metadata.extend({
  files:filesShape,
  overrides:z.record(TargetSchema,filesShape).default({}),
}).superRefine((p,c)=>{
  const size = new TextEncoder().encode(JSON.stringify(p)).length;
  if(size>1500000) c.addIssue({code:"custom",message:"Definition is too large"});
  for (const [target,files] of Object.entries(p.overrides)) {
    if(!p.targets.includes(TargetSchema.parse(target)) || !filesShape.safeParse({...p.files,...files}).success)
      c.addIssue({code:"custom",message:"Invalid override for "+target});
  }
});
export type Definition=z.infer<typeof Definition>;
export const AgentSummary=z.object({
  name:Id, description:z.string().max(2000),model:z.string().max(100).optional(),
  tools:z.array(z.string().max(150)),deny:z.array(z.string().max(150)),skills:z.array(Id),extra:z.array(z.string()),restricted:z.boolean(),
}).strict();
export const Manifest = Metadata.extend({
  agent:AgentSummary.optional(),
  schemaVersion:z.literal(2), digest:Hash, adapter:Version, hashes:z.record(safeName,Hash),
  variants:z.record(TargetSchema,z.record(safeName,Hash)).default({}),
});
export type Manifest=z.infer<typeof Manifest>;
export const Published = Manifest.extend({
  channel:Channel, url:z.string().max(512), publisher:z.string().max(128), publishedAt:z.string().datetime(),
  previous:Version.nullable(), origin:z.string().max(260).optional(),
});
export type Published=z.infer<typeof Published>;
export const Selection = z.object({
  ref:Key, target:TargetSchema, scope:Scope, channel:Channel.default("stable"), pin:Version.optional(),
  mode:z.enum(["manual","automatic"]).default("manual"),
}).strict();
export type Selection=z.infer<typeof Selection>;
export const Profile=z.object({
  schemaVersion:z.literal(2), name:Id, items:z.array(Selection).min(1).max(100)
}).strict();
export type Profile=z.infer<typeof Profile>;
export const Trust=z.object({
  command:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/).optional(),
  args:z.array(z.string().max(500).regex(/^[a-zA-Z0-9_./:@=,+-]+$/)).max(40).default([]),
  url:z.string().url().refine(u=>u.startsWith("https://"),"HTTPS URL required").optional(),
  transport:z.enum(["stdio","http","sse"]).optional(),
  env:z.array(z.string().regex(/^[A-Z_][A-Z_0-9]{0,63}$/)).max(50).default([]),
  event:z.enum(["PreToolUse","PostToolUse","PostToolUseFailure","UserPromptSubmit","PreCompact","SessionStart","Stop","SessionEnd"]).optional(),
  matcher:z.string().regex(/^[A-Za-z|*]{1,80}$/).optional(),
}).strict().superRefine((t,c)=>{
  if(!t.command&&!t.url)c.addIssue({code:z.ZodIssueCode.custom,message:"command or url required"});
});
export type Trust=z.infer<typeof Trust>;

export const Feed=z.object({
  schemaVersion:z.literal(2), releases:z.array(Published).max(5000), history:z.array(Published).max(5000).optional(),
  withdrawn:z.array(z.object({key:Key,channel:Channel,version:Version})).max(5000),
}).strict().superRefine((feed,c)=>{
  const codes=new Set<string>(),digests=new Map<string,string>();
  const active=new Set(feed.releases.map(r=>keyOf(r)+":"+r.channel));
  const stopped=new Set(feed.withdrawn.map(r=>r.key+":"+r.channel+"@"+r.version));
  if(active.size!==feed.releases.length)c.addIssue({code:"custom",message:"Duplicate active release"});
  for(const r of [...feed.releases,...feed.history??[]]) {
    const k=keyOf(r)+":"+r.channel,v=keyOf(r)+"@"+r.version,full=k+"@"+r.version;
    if(codes.has(full)||!active.has(k)||r.url!=="/api/registry/"+r.digest||stopped.has(full)||digests.has(v)&&digests.get(v)!==r.digest)
      c.addIssue({code:"custom",message:"Invalid active release: "+full});
    codes.add(full);digests.set(v,r.digest);
  }
});
export type Feed=z.infer<typeof Feed>;

export const eccUpstream="https://github.com/affaan-m/ECC";
export function mappedLegacy(skill:{source?:string;repoUrl?:string;sourcePath?:string}){
  if(skill.source!=="awesome-claude-code"||skill.repoUrl!==eccUpstream)return;
  const id=/^(?:\.agents|\.kiro|docs\/(?:es|ja-JP))\/skills\/([a-z0-9-]+)$/.exec(skill.sourcePath??"")?.[1];
  if(Id.safeParse(id).success)return "ecc:skill:"+id;
}

export function withPackageId(def:Definition,id:string):Definition {
  function rename(files:Record<string,string>){
    const updated={...files};
    for(const k of ["SKILL.md","AGENT.md"])if(updated[k]){
      updated[k]=updated[k].replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/,header=>
        header.replace(/^name:[ \t]*[^\r\n]*$/m,()=>"name: "+JSON.stringify(id)));
    }
    if(updated["profile.json"]){
      try{
        const value=JSON.parse(updated["profile.json"]);
        if(value.name===def.id)updated["profile.json"]=JSON.stringify({...value,name:id},null,2);
      }catch{ /* Keep incomplete editor input for validation. */ }
    }
    return updated;
  }
  return {...def,id,files:rename(def.files),overrides:Object.fromEntries(Object.entries(def.overrides).map(([t,f])=>[t,rename(f)]))};
}
export function accessSummary(m:Manifest){
  const a=m.agent;
  if(!a)return m.permissions;
  return [...new Set([...m.permissions,...(a.tools.length?a.tools.map(t=>"allow:"+t):["inherit"]),
    ...a.deny.map(t=>"deny:"+t),...(a.model?["model:"+a.model]:[]),...a.skills.map(s=>"skill:"+s)])];
}
