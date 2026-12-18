import { readdirSync } from "node:fs";
import { keyOf } from "@skillbrew/registry/v2";
import { read, type Context } from "../engine/transaction.js";
import { createResolver } from "../engine/resolver.js";

export async function recommend(ctx:Context) {
  const entries=readdirSync(ctx.project,{withFileTypes:true});
  const files=entries.filter(e=>e.isFile()).map(e=>e.name);
  const dirs=entries.filter(e=>e.isDirectory()).map(e=>e.name);
  const reasons=new Map<string,Set<string>>();
  function signal(reason:string,...ids:string[]){
    for(const id of ids){
      const set=reasons.get(id)??new Set();
      set.add(reason);reasons.set(id,set);
    }
  }
  const django=["django-patterns","django-reviewer","review-helper"];
  if(files.includes("manage.py"))signal("Django (manage.py)",...django);
  for(const name of ["requirements.txt","pyproject.toml","Pipfile","setup.cfg"]) {
    if(!files.includes(name))continue;
    const text=read(ctx.project,name,512*1024)?.toString()??"";
    if(/(?:^|[\s"'])django(?:[\s"'<>~=!\[]|$)/im.test(text))signal("Django ("+name+")",...django);
  }
  if(files.some(n=>n.endsWith(".tf"))||dirs.includes("terraform"))signal("Terraform (*.tf, terraform/)","terraform-engineer","terraform-validator");
  if(files.includes("package.json"))signal("Node.js (package.json)","backend-patterns","coding-standards");
  if(files.includes("tsconfig.json"))signal("TypeScript (tsconfig.json)","ts-strict-guard","typescript-pro");
  if(files.includes("go.mod"))signal("Go (go.mod)","golang-patterns");
  if(files.includes("Cargo.toml"))signal("Rust (Cargo.toml)","rust-patterns");
  if(files.some(n=>/^Dockerfile(?:\.|$)|^(?:docker-)?compose\.ya?ml$/i.test(n)))signal("Docker (Dockerfile / Compose)","docker-patterns","dockerfile-validator");
  if(dirs.some(n=>["k8s","kubernetes","charts"].includes(n))||files.includes("Chart.yaml"))signal("Kubernetes (manifests or charts)","kubernetes-specialist","k8s-yaml-validator");
  if(dirs.includes(".github")&&readdirSync(ctx.project+"/.github",{withFileTypes:true}).some(n=>n.name==="workflows"&&n.isDirectory()))signal("CI (.github/workflows)","github-actions","github-actions-validator");
  if(files.includes(".gitlab-ci.yml"))signal("CI (.gitlab-ci.yml)","gitlab-ci-validator");
  if(!reasons.size)return [];
  const resolver=createResolver(ctx,{offline:true,dryRun:true});
  const current=(await resolver.list()).map(x=>x.manifest).filter(m=>["skill","agent"].includes(m.kind));
  const legacy=await resolver.visibleLegacy("stable");
  const result=[];
  for(const [id,signals] of reasons){
    const choices=current.filter(m=>m.id===id);
    for(const m of choices)result.push({ref:keyOf(m),version:m.version,targets:m.targets,reasons:[...signals]});
    const v1=legacy.find(s=>s.id===id);
    if(v1&&!choices.some(m=>m.kind==="skill"&&m.upstream?.startsWith(v1.repoUrl)))
      result.push({ref:"legacy:skill:"+id,version:v1.version,targets:v1.targets,reasons:[...signals]});
  }
  return result;
}
