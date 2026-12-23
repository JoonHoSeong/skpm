import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import fs from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";

test("offline local packages install, repeat, upgrade and remove without disturbing user config",t=>{
  const tmp=fs.mkdtempSync(join(tmpdir(),"skb-local-"));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  for(const dir of ["home","project","src/agents","src/mcp-configs","src/skills/demo/__pycache__","src/hooks","src/commands","src/rules"])
    fs.mkdirSync(join(tmp,dir),{recursive:true});
  const cwd=join(tmp,"project");
  function cli(...args:string[]){
    const r=spawnSync(process.execPath,[resolve("dist/index.js"),"--offline",...args],{
      cwd,encoding:"utf8",env:{...process.env,HOME:join(tmp,"home")}
    });
    assert.equal(r.status,0,args.join(" ")+" "+r.stderr+" "+r.stdout.slice(0,200));
    return r.stdout;
  }
  const write=(path:string,text:string|Buffer)=>fs.writeFileSync(join(tmp,"src",path),text);
  write("LICENSE","MIT License\nPermission is hereby granted");
  write("agents/helper.md","---\nname: helper\ndescription: Test helper\n---\nRead only.");
  write("skills/demo/SKILL.md","---\nname: demo\ndescription: Demo\n---\nTest");
  write("skills/demo/__pycache__/sample.pyc",Buffer.from([255]));
  write("rules/policy.md","# Policy\nTest");
  write("commands/check.md","# Check\nTest");
  write("hooks/hooks.json",JSON.stringify({hooks:{finish:{event:"Stop",command:"node",args:["stop.js"]}}}));
  const config=join(cwd,".mcp.json");
  const original={other:true,mcpServers:{local:{command:"local"}}};
  fs.writeFileSync(config,JSON.stringify(original));
  const mcp=(arg:string)=>write("mcp-configs/mcp-servers.json",JSON.stringify({mcpServers:{
    demo:{command:"node",args:[arg],type:"stdio",env:{API_KEY:"${API_KEY}"}},remote:{url:"https://example.org/mcp",type:"sse"}
  }}));
  mcp("one.js");
  cli("source","add","fixture","--path",join(tmp,"src"));
  function install(kind:string,id:string,target="claude",action="add",scope="--project"){
    const args=[...(kind?[kind]:[]),action,id,"-t",target,scope];
    const preview=cli("--dry-run",...args);
    const plan=preview.match(/"planId":\s*"([a-f0-9]+)"/)?.[1];
    assert.ok(plan,preview.slice(0,250));
    cli(...args,"--trust",plan,"--expected",plan);
  }
  for(const [kind,id,path,target="claude"] of [
    ["mcp","demo",".mcp.json"],["hook","finish",".claude/settings.local.json"],
    ["agent","helper",".claude/agents/helper.md"],["command","check",".claude/commands/check.md"],
    ["rule","policy",".claude/rules/policy.md"],["","demo",".agents/skills/demo/SKILL.md","codex"],
    ["agent","helper",".codex/agents/helper.toml","codex"],["agent","helper",".opencode/agents/helper.md","opencode"]
  ]){
    install(kind,id,target);
    const output=join(cwd,path);
    assert.ok(fs.existsSync(output),path);
    install(kind,id,target);
    if(kind==="mcp"){
      install(kind,"remote");
      mcp("two.js");
      cli("source","sync","fixture");
      install(kind,id,target,"upgrade");
      const servers=JSON.parse(fs.readFileSync(config,"utf8")).mcpServers;
      assert.deepEqual(servers.demo.args,["two.js"]);
      assert.deepEqual(servers.demo.env,{API_KEY:"${API_KEY}"});
      assert.equal(servers.remote.type,"sse");
      cli("mcp","remove","remote","-t","claude","--project");
    }
    cli(...(kind?[kind]:[]),"remove",id,"-t",target,"--project");
    if(kind==="mcp")assert.deepEqual(JSON.parse(fs.readFileSync(config,"utf8")),original);
    else if(kind==="hook")assert.doesNotMatch(fs.readFileSync(output,"utf8"),/stop.js/);
    else assert.ok(!fs.existsSync(output));
  }

  const skills="codex,claude,cursor,antigravity,gemini,copilot,opencode,cline,kiro,pi,windsurf,roo,harness,qwen,openclaw";
  for(const scope of ["--global","--project"]){
    const global=scope==="--global";
    const root=global?join(tmp,"home"):cwd;
    const hosts=skills+(global?",hermes":"");
    install("","demo",hosts,"add",scope);
    install("","demo",hosts,"add",scope);
    const listing=cli("list",scope);
    for(const name of hosts.split(","))assert.ok(listing.includes('"target": "'+name+'"'),name);
    cli("remove","demo","-t",hosts,scope);
    const agents="codex,claude,cursor,gemini,opencode,kiro,qwen,copilot";
    install("agent","helper",agents,"add",scope);
    for(const name of ["gemini","cursor","kiro"])assert.match(fs.readFileSync(join(root,"."+name+"/agents/helper.md"),"utf8"),/Read only/);
    cli("agent","remove","helper","-t",agents,scope);
    const targets="codex,cursor,gemini,kiro,qwen,opencode,pi,"+(global?"antigravity,copilot,cline":"claude");
    const toml=join(root,".codex/config.toml");
    const base='# keep\nmodel = "test"\n[mcp_servers.other]\ncommand = "other"\n';
    fs.mkdirSync(join(root,".codex"),{recursive:true});
    fs.writeFileSync(toml,base);
    install("mcp","demo",targets,"add",scope);
    install("mcp","demo",targets,"add",scope);
    assert.match(fs.readFileSync(toml,"utf8"),/env_vars = \["API_KEY"\]/);
    assert.deepEqual(JSON.parse(fs.readFileSync(join(root,global?".config/opencode/opencode.json":"opencode.json"),"utf8")).mcp.demo.command,["node","two.js"]);
    assert.doesNotMatch(cli("mcp","list",scope),/"modified"/);
    cli("mcp","remove","demo","-t",targets,scope);
    assert.equal(fs.readFileSync(toml,"utf8"),base);
  }
});
