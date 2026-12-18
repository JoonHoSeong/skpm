import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdtempSync,mkdirSync,realpathSync,rmSync,writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli=fileURLToPath(new URL("../dist/index.js",import.meta.url));
const tmp=realpathSync(mkdtempSync(join(tmpdir(),"skillbrew-discovery-")));
const [home,A,B]=["home","project-a","project-b"].map(n=>join(tmp,n));
const codexHome=join(home,".codex");
for(const dir of [home,codexHome,A,B,join(A,".git"),join(B,".git")])mkdirSync(dir,{mode:0o700});
const env={HOME:home,USERPROFILE:home,PATH:process.env.PATH,CODEX_HOME:codexHome,SKILLBREW_OFFLINE:"1",
  OPENAI_BASE_URL:"http://127.0.0.1:1",XDG_CONFIG_HOME:home,XDG_CACHE_HOME:home,NO_COLOR:"1"};
writeFileSync(join(codexHome,"config.toml"),[
  'check_for_update_on_startup = false','[analytics]','enabled = false',
  ...[A,B].flatMap(p=>["[projects."+JSON.stringify(p)+"]",'trust_level = "trusted"']),
].join("\n"));
function install(cwd,...args){
  const run=(...flags)=>spawnSync(process.execPath,[cli,...args,"--target","codex","--json","--offline",...flags],{cwd,env,encoding:"utf8"});
  const before=run("--dry-run"),p=JSON.parse(before.stdout);
  assert.equal(before.status,0,before.stdout);
  const result=run(...(p.result.trust.length?["--trust",p.result.planId]:[]),"--expected",p.result.planId);
  assert.equal(result.status,0,result.stdout);
}
async function discover(){
  const server=spawn("codex",["app-server"],{cwd:A,env,stdio:["pipe","pipe","ignore"]});
  const timer=setTimeout(()=>server.kill(),15000);
  const send=(method,params,id)=>server.stdin.write(JSON.stringify({id,method,params})+"\n");
  const output=createInterface({input:server.stdout});
  try{
    send("initialize",{clientInfo:{name:"skillbrew-local-check",version:"0.3.0"}},1);
    let discoveries,config;
    for await(const line of output){
      const r=JSON.parse(line);
      if(!r.id)continue;
      if(r.error)throw Error("Discovery unavailable for request "+r.id+": "+r.error.code);
      if(r.id===1){
        send("initialized",{});
        send("skills/list",{cwds:[A,B],forceReload:true},2);
        send("config/read",{cwd:A,includeLayers:false},3);
      }
      if(r.id===2)discoveries=r.result.data;
      if(r.id===3)config=r.result.config;
      if(discoveries&&config){
        const outputFor=(cwd)=>discoveries.find(item=>item.cwd===cwd)?.skills
          .filter(s=>["django-patterns","skillbrew"].includes(s.name)).map(s=>({name:s.name,scope:s.scope,enabled:s.enabled,local:s.path.startsWith(cwd+"/")}));
        return {A:outputFor(A),B:outputFor(B),agentVisibleInConfigRead:Boolean(config.agents?.["review-helper"])};
      }
    }
    throw Error("Codex closed before returning discovery results");
  }finally{clearTimeout(timer);server.stdin.end();server.kill()}
}
try{
  const version=spawnSync("codex",["--version"],{cwd:A,env,encoding:"utf8"}).stdout?.trim();
  install(A,"init","--global");
  install(A,"agent","add","review-helper","--project");
  install(A,"add","ecc:skill:django-patterns","--project");
  const first=await discover();
  function promptProbe(cwd){
    const probe=spawnSync("codex",["debug","prompt-input"],{cwd,env,encoding:"utf8",timeout:8000,maxBuffer:4*1024*1024});
    if(probe.status!==0)return {available:false};
    const text=JSON.stringify(JSON.parse(probe.stdout));
    return {available:true,agentName:text.includes("review-helper"),agentDescription:text.includes("Review the supplied diff for regressions"),skillName:text.includes("django-patterns"),meta:text.includes("Skillbrew로 코딩 도구의"),bytes:Buffer.byteLength(text)};
  }
  const toml=spawnSync("python3",["-c","import tomllib; d=tomllib.load(open('.codex/agents/review-helper.toml','rb')); assert d['name']=='review-helper' and d['developer_instructions'] and d['description']"],{cwd:A,env});
  assert.equal(toml.status,0,"Requires python3 with tomllib to parse the generated agent");
  const probes={A:promptProbe(A),B:promptProbe(B)};
  assert.ok(first.A?.some(s=>s.name==="django-patterns"&&s.local&&s.enabled),JSON.stringify(first));
  assert.ok(!first.B?.some(s=>s.name==="django-patterns"));
  assert.ok([first.A,first.B].every(items=>items?.some(s=>s.name==="skillbrew"&&!s.local&&s.enabled)),JSON.stringify(first));
  install(A,"init","--project");
  const overlap=await discover();
  install(A,"remove","skillbrew","--global");
  install(A,"agent","remove","review-helper","--project");
  install(A,"agent","add","review-helper","--global");
  const reverse=await discover();
  assert.ok(reverse.A?.some(s=>s.name==="skillbrew"&&s.local));
  assert.ok(!reverse.B?.some(s=>s.name==="skillbrew"));
  const globalAgent={A:promptProbe(A),B:promptProbe(B)};
  if(probes.A.available&&probes.B.available){
    assert.equal(probes.A.agentName,true);
    assert.equal(probes.B.agentName,false);
    assert.ok(globalAgent.A.agentName&&globalAgent.B.agentName);
  }
  console.log(JSON.stringify({version,first,overlap,probes,reverse,globalAgent,toml:true,modelGenerationRequested:false}));
}finally{rmSync(tmp,{recursive:true,force:true})}
