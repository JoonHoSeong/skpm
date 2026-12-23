import test from "node:test";
import assert from "node:assert/strict";
import { Definition, render, compatibility, mergeConfig, sha, canonical } from "@skillbrew/registry/v2";
export const make = (fields={}) => Definition.parse({
  source:"reviewed", kind:"agent",id:"review",description:"Review a change",version:"1.0.0",author:"Examiner",
  revision:"a".repeat(64),license:"MIT",targets:["codex","claude"],files:{"AGENT.md":agent()},...fields,
});
function agent(extra=""){return "---\nname: review\ndescription: Review a change\n"+extra+"---\nRead the supplied diff. Never edit files.\n"}
test("native Claude and converted Codex have independent activation and escaped instructions",()=>{
  const def=make();
  const c=render(def,"codex","project");
  const out=c.files[".codex/agents/review.toml"];
  assert.match(out,/developer_instructions = "Read/);
  assert.equal(c.level,"converted");
  assert.deepEqual(render(def,"claude","global").files,{".claude/agents/review.md":agent()});
  assert.throws(()=>render(make({files:{"AGENT.md":agent("model: sonnet\ntools: Read, Glob\n")}}),"codex","project"),/model|tools/i);
  assert.throws(()=>render(make({files:{"AGENT.md":agent("hooks: {}\n")}}),"claude","project"));
  assert.throws(()=>render(make({files:{"AGENT.md":agent("tools: Read\n")}}),"cursor","project",{asSkill:true}));
  assert.equal(render(make({targets:["cursor"]}),"cursor","global",{asSkill:true}).level,"partial");
  assert.throws(()=>render(def,"gemini","global"));
});
test("skill bases, global-only and unavailable features",()=>{
  assert.equal(compatibility("skill","codex","project").base,".agents/skills");
  assert.equal(compatibility("skill","cursor","global").base,".cursor/skills");
  assert.equal(compatibility("skill","openclaw","global").base,".openclaw/skills");
  assert.equal(compatibility("skill","qwen","project").base,".qwen/skills");
  assert.equal(compatibility("skill","hermes","project").level,"unsupported");
  assert.equal(compatibility("agent","kiro","project").level,"converted");
  assert.equal(compatibility("mcp","claude","global").level,"unsupported");
  assert.throws(()=>render(make({kind:"skill",targets:["custom"],files:{"SKILL.md":agent()}}),"custom","project",{dir:"../bad"}));
});
test("risky files require explicit trust, merge and remove only the owned key",()=>{
  const config={command:"node",args:["app.js"],env:["API_KEY"]};
  const m=make({kind:"mcp",targets:["claude"],files:{"mcp.json":JSON.stringify(config)}});
  const out=render(m,"claude","project");
  assert.ok(out.trust.some(t=>t.includes("API_KEY")));
  const existing=JSON.stringify({other:true,mcpServers:{local:{command:"local"}}});
  const add=mergeConfig(existing,out.config);
  assert.match(add.text,/\\?\$\{API_KEY\}/);
  assert.equal(JSON.parse(add.text).mcpServers.local.command,"local");
  assert.throws(()=>mergeConfig(add.text,out.config));
  assert.throws(()=>mergeConfig(add.text.replace("app.js","change"),out.config,add.hash));
  assert.deepEqual(JSON.parse(mergeConfig(add.text,out.config,add.hash,true).text),JSON.parse(existing));
  const hook=render(make({kind:"hook",targets:["claude"],files:{"hook.json":JSON.stringify({...config,env:[],event:"Stop"})}}),"claude","project");
  const added=mergeConfig('{"hooks":{"Stop":[{"other":1}]}}',hook.config);
  assert.deepEqual(JSON.parse(mergeConfig(added.text,hook.config,added.hash,true).text),{hooks:{Stop:[{other:1}]}});
  for(const bad of [{command:"echo; ls"}, {args:["$(echo x)"]},{env:{SECRET:"value"}}])
    assert.throws(()=>render({...m,files:{"mcp.json":JSON.stringify({...config,...bad})}},"claude","project"));
});

test("manifest describes rendered agent and runtime access without exposing secret values",async ()=>{
  const {release}=await import("@skillbrew/registry/v2");
  const m=release(make({targets:["claude"],files:{"AGENT.md":agent("tools: Read, Grep\ndisallowedTools: Bash\nmodel: sonnet\n")}}));
  assert.deepEqual(m.agent.tools,["Read","Grep"]);
  assert.deepEqual(m.agent.deny,["Bash"]);
  assert.equal(m.agent.model,"sonnet");
  assert.equal("instructions" in m.agent,false);
  assert.throws(()=>render(make({kind:"mcp",targets:["claude"],files:{"mcp.json":JSON.stringify({command:"example",args:["--api-key=credential"]})}}),"claude","project"));
  assert.throws(()=>mergeConfig('{"mcpServers":{},"mcpServers":{}}',{group:"mcpServers",key:"x",value:{}}));
  assert.throws(()=>mergeConfig('{"__proto__":{}}',{group:"mcpServers",key:"x",value:{}}));
  assert.throws(()=>render(make({kind:"skill",files:{"SKILL.md":agent(),"references/.env":"SECRET=data"}}),"claude","project"));
  assert.throws(()=>render(make({kind:"skill",files:{"SKILL.md":agent()+" [escape](../../outside.md)"}}),"claude","project"));
  assert.throws(()=>render(make({kind:"skill",files:{"SKILL.md":agent()+" [missing](references/missing.md)"}}),"claude","project"));
});

test("Codex MCP settings keep adjacent tables and reject edited or conflicting servers",()=>{
  const def=make({kind:"mcp",files:{"mcp.json":JSON.stringify({command:"node",args:["test.js"],env:["TOKEN"]})}});
  const part=render(def,"codex","global").config!;
  const base='# user\nmodel = "demo"\n[mcp_servers.other]\ncommand = "keep"\n';
  const add=mergeConfig(base,part);
  assert.equal(mergeConfig(add.text,part,add.hash).text,add.text);
  const tail='[projects."/tmp"]\ntrust_level = "trusted"\n';
  assert.equal(mergeConfig(add.text+tail,part,add.hash,true).text,base+tail);
  assert.throws(()=>mergeConfig(add.text.replace("test.js","custom.js"),part,add.hash,true),/modified/);
  assert.throws(()=>mergeConfig(add.text+"enabled = false\n",part,add.hash,true),/Extra/);
  assert.throws(()=>mergeConfig('[mcp_servers."review"]\ncommand="custom"\n',part),/existing/);
  assert.throws(()=>mergeConfig('notes = """\ncontent\n"""\n',part),/multiline/);
});

test("remote MCP uses each host's HTTP configuration and refuses incompatible transports",()=>{
  const url="https://example.org/mcp";
  const config=(target,transport="http")=>render(make({kind:"mcp",targets:[target],
    files:{"mcp.json":JSON.stringify({url,transport})}}),target,"global").config!.value;
  assert.deepEqual(config("gemini"),{httpUrl:url});
  assert.deepEqual(config("qwen","sse"),{url});
  assert.deepEqual(config("opencode"),{type:"remote",url});
  assert.deepEqual(config("pi"),{url});
  assert.throws(()=>config("codex","sse"),/Streamable/);
  assert.throws(()=>config("pi","sse"),/Streamable/);
});
