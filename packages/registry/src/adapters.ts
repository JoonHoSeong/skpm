import { mergeCodex } from "./codex-config";
import { canonical, Definition, fail, checkPath, parseAgent, sha, Trust, z, type Scope, type Target, frontMatter } from "./artifact";
import { parseDocument } from "yaml";
import { compatibility, type Level } from "./hosts";

export type ConfigPart={group:"mcpServers"|"hooks"|"mcp"|"mcp_servers";key:string;value:unknown};
type Output={
  base:string;files:Record<string,string>;level:Exclude<Level,"unsupported">;warnings:string[];trust:string[];permissions:string[];
  config?:ConfigPart; next:string;
};
type Options={dir?:string;asSkill?:boolean;base?:string};
const record=z.record(z.unknown());
export function mergeConfig(text:string,part:ConfigPart,previous?:string,remove=false) {
  if(part.group==="mcp_servers")return mergeCodex(text,part.key,part.value,previous,remove);
  const original=JSON.parse(text||"{}",(key,value)=>{
    if(["__proto__","constructor","prototype"].includes(key))fail("VERIFY","Unsafe configuration key");
    return value;
  });
  if(text&&parseDocument(text,{schema:"json",uniqueKeys:true}).errors.length)fail("CONFLICT","Ambiguous settings. Merge JSON manually.");
  const data=record.parse(original);
  const group=record.parse(data[part.group]??{});
  const valueHash=sha(canonical(part.value));
  if(part.group==="hooks"){
    const list=z.array(z.unknown()).parse(group[part.key]??[]);
    const matches=list.filter(v=>sha(canonical(v))===(previous??valueHash));
    if(previous ? matches.length!==1 : matches.length>0)fail("CONFLICT","Hook missing, changed or duplicated");
    if(previous){
      const i=list.indexOf(matches[0]);
      if(remove)list.splice(i,1);
      else {
        if(list.some((v,j)=>j!==i&&sha(canonical(v))===valueHash))fail("CONFLICT","Hook already registered");
        list[i]=part.value;
      }
    }else if(!remove)list.push(part.value);
    if(list.length) group[part.key]=list;
    else delete group[part.key];
  }else{
    const old=group[part.key];
    if(previous ? old===undefined||sha(canonical(old))!==previous : old!==undefined)
      fail("CONFLICT","MCP key changed or unmanaged: "+part.key);
    if(remove) delete group[part.key];
    else group[part.key]=part.value;
  }
  if(Object.keys(group).length)data[part.group]=group;
  else delete data[part.group];
  return {text:!remove&&previous===valueHash?text:JSON.stringify(data,null,2)+"\n",hash:valueHash};
}

function configPart(def:Definition,files:Record<string,string>,out:Output,target:Target) {
  const name=def.kind+".json";
  if(!files[name])fail("VERIFY","Expected "+name);
  const cmd=Trust.parse(JSON.parse(files[name]));
  const argv=cmd.command?[cmd.command,...cmd.args]:[];
  if(argv.some(s=>s.startsWith("/")||s.split("/").includes("..")||/^(?:[a-z]:|--(?:token|password|secret|api-key)(?:=|$))/i.test(s)))
    fail("VERIFY","Only relative, non-secret arguments are supported");
  out.trust.push(canonical({...(argv.length?{argv}:{}),...(cmd.url?{url:cmd.url,transport:cmd.transport??"http"}:{}),environment:cmd.env,scope:out.base,event:cmd.event,matcher:cmd.matcher}));
  if(def.kind==="mcp"){
    if(cmd.event||cmd.matcher) fail("VERIFY","MCP does not accept hook settings");
    if(cmd.url ? cmd.command||cmd.args.length||cmd.env.length||cmd.transport==="stdio"
               : cmd.transport&&cmd.transport!=="stdio")fail("VERIFY","Incompatible MCP transport settings");
    const key=def.id;
    const sse=cmd.transport==="sse";
    const env=Object.fromEntries(cmd.env.map(k=>[k,target==="cursor"?"${env:"+k+"}":target==="opencode"?"{env:"+k+"}":"${"+k+"}"]));
    if(target==="codex"){
      if(sse)fail("UNSUPPORTED","Codex requires Streamable HTTP or stdio");
      const fields=cmd.url?{url:cmd.url}:{command:cmd.command,args:cmd.args,env_vars:cmd.env};
      const value=Object.entries(fields).map(([k,v])=>k+" = "+JSON.stringify(v).replace(/\x7f/g,"\\u007f")+"\n").join("");
      out.config={group:"mcp_servers",key,value};
    }else if(target==="opencode"){
      out.config={group:"mcp",key,value:cmd.url?{type:"remote",url:cmd.url}:{type:"local",command:argv,environment:env}};
    }else{
      let value:Record<string,unknown>={command:cmd.command,args:cmd.args,env};
      if(cmd.url){
        if(target==="gemini"||target==="qwen")value=sse?{url:cmd.url}:{httpUrl:cmd.url};
        else if(target==="antigravity"){
          if(sse)fail("UNSUPPORTED","Use Streamable HTTP for Antigravity");
          value={serverUrl:cmd.url};
        }else if(target==="pi"){
          if(sse)fail("UNSUPPORTED","Pi requires Streamable HTTP or stdio");
          value={url:cmd.url};
        }else if(target==="kiro"||target==="cursor")value={url:cmd.url};
        else value={type:sse?"sse":"http",url:cmd.url};
      }
      if(target==="copilot")value={type:cmd.url?(sse?"sse":"http"):"local",...value,tools:["*"]};
      out.config={group:"mcpServers",key,value};
    }
  }else{
    if(!cmd.event||cmd.env.length||!cmd.command)fail("VERIFY","Hook requires a command, event and no inline environment");
    out.config={group:"hooks",key:cmd.event,value:{...(cmd.matcher?{matcher:cmd.matcher}:{}),
      hooks:[{type:"command",command:argv.join(" ")}]}};
  }
  if(Object.keys(files).some(f=>f!==name&&!/^LICENSE|^NOTICE/.test(f)))fail("UNSUPPORTED","Executable resources must be installed independently");
}
const risky=(file:string)=>!/\.(?:md|txt|rst|json|csv|toml|ya?ml|png|jpg|jpeg|gif|webp)$/i.test(file) && !/^(LICENSE|NOTICE)(\..*)?$/.test(file);
const agentTools=["Read","Grep","Glob","Bash","Write","Edit","WebFetch","WebSearch","NotebookEdit","AskUserQuestion","Skill","Task","Agent","TodoWrite"];
function toolNames(values:string[]) {
  for(const name of values)if(!agentTools.includes(name)&&!/^mcp__[a-zA-Z0-9_-]+__[a-zA-Z0-9_-]+$/.test(name))
    fail("UNSUPPORTED","Unknown tool: "+name);
}
export function render(input:Definition,target:Target,scope:Scope,opts:Options={}):Output {
  const def=Definition.parse(input);
  const files={...def.files,...def.overrides[target]};
  const {kind,id}=def;
  validateReferences(files,kind==="skill"||Boolean(opts.asSkill));
  const {base,level,limitations,next}=compatibility(opts.asSkill?"skill":kind,target,scope);
  if(level==="unsupported" || !def.targets.includes(target))fail("UNSUPPORTED",kind+" on "+target+"/"+scope,next);
  if(opts.asSkill&&kind!=="agent")fail("INPUT","--as-skill requires agent");
  const out:Output={base,level,next,files:{},permissions:[...def.permissions],warnings:[...limitations],trust:[]};
  const add=(path:string,body:string)=>{
    const p=checkPath(path);
    if(Object.hasOwn(out.files,p))fail("CONFLICT","Output collision: "+p);
    out.files[p]=body;
  };
  const resources=(main:string)=>{
    for(const [name,body] of Object.entries(files))if(name!==main){
      if(!/^(?:LICENSE|NOTICE)(?:\..*)?$/.test(name)&&!name.startsWith("references/"))
        fail("UNSUPPORTED","Unmapped resource: "+name);
      add(".skpm/resources/"+def.source+"/"+kind+"/"+id+"/"+name,body);
    }
  };
  if(kind==="bundle"||kind==="profile")fail("INPUT","Expand the selection before rendering");
  if(kind==="hook"||kind==="mcp"){
    configPart(def,files,out,target);
    return out;
  }
  if(kind==="skill"||opts.asSkill){
    if(target==="custom"&&!opts.dir)fail("INPUT","custom requires --dir");
    out.base=checkPath(opts.base??opts.dir??base);
    if(opts.asSkill) {
      const a=parseAgent(files["AGENT.md"]??"");
      if(a.restricted||a.model||a.skills.length||a.extra.length||def.permissions.length) fail("UNSUPPORTED","Cannot enforce agent constraints in a skill");
      out.level="partial";out.warnings.push("Instructions only. No independent context, model or parallel invocation.");
      delete files["AGENT.md"];
      files["SKILL.md"]="---\nname: "+id+"\ndescription: "+JSON.stringify(a.description)+"\n---\n"+a.instructions;
    }
    if(!files["SKILL.md"]?.trim())fail("VERIFY","Missing SKILL.md");
    const fields=frontMatter(files["SKILL.md"]).fields;
    if(typeof fields.name!=="string"||!fields.name||typeof fields.description!=="string")fail("VERIFY","Missing skill name or description");
    if(fields.hooks||fields["allowed-tools"]||fields.context)out.trust.push("Skill settings: "+canonical({hooks:fields.hooks,tools:fields["allowed-tools"],context:fields.context}));
    for(const [name,body] of Object.entries(files)){
      if(risky(name)||/^#!/.test(body))out.trust.push("Script/resource: "+name);
      add(out.base+"/"+id+"/"+name,body);
    }
  }else if(kind==="agent"){
    const raw=files["AGENT.md"]??"";
    const a=parseAgent(raw);
    if(a.name!==id)fail("VERIFY","Agent name does not match package id");
    if(a.skills.some(s=>!def.dependencies.some(d=>d.includes(":skill:"+s+"@"))))fail("VERIFY","Unpinned agent skill");
    if(a.extra.some(x=>x!=="color"))fail("UNSUPPORTED","Unknown agent fields: "+a.extra.join(", "));
    if(target==="claude"){
      toolNames([...a.tools,...a.deny]);
      if(a.model&&!/^(?:sonnet|haiku|opus|inherit|claude-[a-z0-9.-]+)$/.test(a.model))fail("UNSUPPORTED","Claude model: "+a.model);
      if(a.restricted&&!a.tools.length&&!a.deny.length)fail("VERIFY","Empty tool policy");
      add(base+"/"+id+".md",raw);
    }else{
      if(a.restricted||a.skills.length||a.extra.length||a.model&&a.model!=="inherit"||def.permissions.length)
        fail("UNSUPPORTED","Cannot preserve model, tools, skills or original fields on "+target);
      const quote=(text:string)=>JSON.stringify(text).replace(/\x7f/g,"\\u007f");
      if(target==="codex") {
        add(base+"/"+id+".toml",["name = "+quote(id),"description = "+quote(a.description),
          "developer_instructions = "+quote(a.instructions)].join("\n")+"\n");
      } else if(target==="opencode"){
        add(base+"/"+id+".md","---\ndescription: "+quote(a.description)+"\nmode: subagent\n---\n"+a.instructions);
      } else if(target==="cursor"||target==="gemini"||target==="kiro"||target==="qwen"||target==="copilot"){
        const kindLine=target==="gemini"?"kind: local\n":"";
        add(base+"/"+id+(target==="copilot"?".agent.md":".md"),"---\nname: "+id+"\ndescription: "+quote(a.description)+"\n"+kindLine+"---\n"+a.instructions);
      }else fail("UNSUPPORTED","Unsupported host");
    }
    out.permissions.push(...(a.tools.length?a.tools.map(t=>"allow:"+t):["inherit"]),...a.deny.map(t=>"deny:"+t));
    if(a.model)out.permissions.push("model:"+a.model);
    resources("AGENT.md");
  }else{
    const main=kind.toUpperCase()+".md";
    if(!files[main]?.trim())fail("VERIFY","Missing "+main);
    if(kind==="command"||files[main].includes("!\x60"))out.trust.push("Command instructions: "+main);
    add(base+"/"+id+".md",files[main]);resources(main);
  }
  return out;
}

function validateReferences(files:Record<string,string>,portable:boolean){
  for(const [name,body] of Object.entries(files)){
    if(!name.endsWith(".md"))continue;
    const content=body.replace(/^(?:~~~|```)[^\n]*\n[\s\S]*?^(?:~~~|```)[ \t]*$/gm,"");
    for(const match of content.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)){
      if(/^(?:https?:|mailto:)/i.test(match[1]))continue;
      let raw:string;
      try{raw=decodeURIComponent(match[1])}catch{fail("VERIFY","Invalid reference in "+name)}
      if(/^(?:\/|\\|~|[a-z]+:)/i.test(raw))fail("VERIFY","Non-portable reference in "+name);
      if(!/\.(?:md|txt|json|toml|sh|py|js|mjs|ts|ya?ml|csv|png|jpe?g|svg)$/i.test(raw))continue;
      const dir=name.split("/").slice(0,-1);
      for(const seg of raw.split("/")){
        if(seg===".."){if(!dir.length)fail("VERIFY","Reference escapes package in "+name);dir.pop()}
        else if(seg!==".")dir.push(seg);
      }
      const dest=checkPath(dir.join("/"));
      if(!Object.hasOwn(files,dest))fail("VERIFY","Missing reference "+dest+" in "+name);
      if(!portable&&!name.startsWith("references/"))fail("UNSUPPORTED","Host cannot resolve package-relative reference "+dest);
    }
  }
}
