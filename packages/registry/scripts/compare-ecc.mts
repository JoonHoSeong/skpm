import fs from "node:fs";
import {basename,dirname,join,relative,resolve,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import {mappedLegacy} from "../src/contracts.ts";
import {RegistrySchema} from "../src/schema.ts";

const arg=process.argv.slice(2).find(a=>!a.startsWith("-"));
if(!arg)throw new Error("Specify a local ECC checkout");
const root=fs.realpathSync(arg),registry=fileURLToPath(new URL("../",import.meta.url));
const normalized=(path:string)=>path.split(sep).join("/");
const json=(path:string)=>JSON.parse(fs.readFileSync(path,"utf8"));
const files=(dir:string):string[]=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
  if(e.isSymbolicLink())throw new Error("Check symlink: "+e.name);
  return e.isDirectory()?files(join(dir,e.name)):e.isFile()?[join(dir,e.name)]:[];
});
function digest(dir:string){
  const hash=createHash("sha256");
  for(const path of files(dir).sort((a,b)=>normalized(relative(dir,a)).localeCompare(normalized(relative(dir,b)),"en"))){
    hash.update(normalized(relative(dir,path))+"\0").update(fs.readFileSync(path)).update("\0");
  }
  return hash.digest("hex");
}
const all=RegistrySchema.parse(json(join(registry,"registry.json"))).skills;
const old=new Map(all.flatMap(s=>{const ref=mappedLegacy(s);return ref?[[ref,s] as const]:[]}));
const ids=fs.readdirSync(join(root,"skills"),{withFileTypes:true})
  .filter(d=>d.isDirectory()&&fs.existsSync(join(root,"skills",d.name,"SKILL.md"))).map(d=>d.name).sort();
const rows=ids.map(id=>{
  const key="ecc:skill:"+id,entry=old.get(key);
  const upstream=join(root,"skills",id),current=digest(upstream);
  const prior=entry?digest(join(registry,"skills",entry.id)):undefined;
  const text=(dir:string)=>fs.readFileSync(join(dir,"SKILL.md"),"utf8");
  const body=(s:string)=>s.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/,"").trim();
  const main=entry?text(join(registry,"skills",entry.id)):undefined;
  return {key,id,originalId:entry?.id,current,prior,status:!entry?"added":prior===current?"same":"changed",
    collision:all.some(s=>s.id===id&&!mappedLegacy(s)),mainEqual:main===text(upstream),bodyEqual:main!==undefined&&body(main)===body(text(upstream))};
});
const missing=[...old.keys()].filter(k=>!rows.some(x=>x.key===k));
const refs=new Set<string>(),absent=new Set<string>(),escaped=new Set<string>();
const catalog:Record<string,number>={skills:ids.length};
const byType:Record<string,unknown>={};
for(const type of ["skills","agents","rules","commands"]){
  const paths=files(join(root,type)).filter(f=>f.endsWith(".md"));
  for(const path of paths){
    for(const m of fs.readFileSync(path,"utf8").matchAll(/\]\(([^\s#):]+\.md)(?:#[^)]*)?\)/g)){
      if(m[1].startsWith("/"))continue;
      const target=resolve(dirname(path),m[1]);
      const rel=normalized(relative(root,target));
      if(rel.startsWith("../")){escaped.add(m[1]);continue}
      refs.add(rel);
      if(!fs.existsSync(target))absent.add(rel);
    }
  }
  if(type!=="skills"){
    const entries=paths.filter(p=>basename(p)!=="README.md");
    catalog[type]=entries.length;
    byType[type]=entries.map(p=>({path:normalized(relative(root,p)),digest:createHash("sha256").update(fs.readFileSync(p)).digest("hex")}));
  }
}
const hooks=json(join(root,"hooks/hooks.json")).hooks;
catalog.hookEvents=Object.keys(hooks).length;catalog.hookGroups=Object.values(hooks).flat().length;
catalog.mcp=Object.keys(json(join(root,"mcp-configs/mcp-servers.json")).mcpServers).length;
const modules=json(join(root,"manifests/install-modules.json")).modules as {id:string;dependencies?:string[]}[];
const missingDependencies=modules.flatMap(m=>m.dependencies??[]).filter(d=>!modules.some(m=>m.id===d));
const report={
  version:fs.readFileSync(join(root,"VERSION"),"utf8").trim(),catalog,legacySkills:all.length,legacyEcc:old.size,
  added:rows.filter(x=>x.status==="added").length,same:rows.filter(x=>x.status==="same").length,
  changed:rows.filter(x=>x.status==="changed").length,missing,collisions:rows.filter(x=>x.collision).map(x=>x.id),
  identicalMain:rows.filter(x=>x.mainEqual).length,identicalBody:rows.filter(x=>x.bodyEqual).length,
  moduleCount:modules.length,missingDependencies,markdownReferences:refs.size,absent:[...absent],outOfRoot:[...escaped],
  ...(process.argv.includes("--details")?{rows,byType}:{}),
};
console.log(JSON.stringify(report,null,2));
