import { fail, Id, sha } from "./artifact";

// Only edit complete tables we wrote. Preserve unrelated TOML and comments byte-for-byte.
export function mergeCodex(text:string,key:string,value:unknown,previous?:string,remove=false){
  Id.parse(key);
  if(/"""|'''|^\s*\[.*\\u[0-9a-f]/im.test(text))
    fail("CONFLICT","Review multiline or escaped TOML before editing Codex MCP settings");
  const start="# skillbrew begin "+key+"\n";
  const end="# skillbrew end "+key+"\n";
  const offset=text.indexOf(start);
  let before=text,after="";
  if(previous){
    const stop=text.indexOf(end,offset+start.length);
    if(offset<0||stop<0||offset>0&&text[offset-1]!=="\n"||
        sha(text.slice(offset,stop+end.length))!==previous)
      fail("CONFLICT","Codex MCP table missing or modified: "+key);
    before=text.slice(0,offset);
    after=text.slice(stop+end.length);
    if(!/^\s*(?:\[|$)/.test(after.replace(/^\s*#.*$/gm,"")))
      fail("CONFLICT","Extra settings in Codex MCP table: "+key);
  }
  const remaining=before+after;
  for(const line of remaining.split("\n")){
    const clean=line.trim().replace(/['"\s]/g,"");
    if(clean.startsWith("#"))continue;
    if(/^mcp_servers[.=]|^\[\[mcp_servers/.test(clean)||
       clean.startsWith("[mcp_servers."+key+"]")||clean.startsWith("[mcp_servers."+key+".")||
       clean.startsWith("[mcp_servers]"))
      fail("CONFLICT","Review existing Codex MCP configuration: "+key);
  }
  if(remove)return {text:remaining,hash:previous!};
  const block=start+"[mcp_servers."+key+"]\n"+value+end;
  const prefix=before&&!before.endsWith("\n")?before+"\n":before;
  return {text:prefix+block+after,hash:sha(block)};
}
