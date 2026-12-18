import { TARGET_PATHS, GLOBAL_TARGET_PATHS, type Target } from "./schema";
import type { Kind, Scope } from "./contracts";
export type Level="native"|"converted"|"partial"|"unknown"|"unsupported";
export const aliases:Record<string,Target>={agy:"antigravity","gemini-cli":"gemini","kiro-cli":"kiro",hermess:"hermes","qwen-code":"qwen"};
export const canonicalTarget=(s:string)=>Object.hasOwn(aliases,s)?aliases[s]:s;
export function skillBase(t:Target,s:Scope) {
  if(t==="custom")return "";
  if(t==="codex")return ".agents/skills";
  if(t==="cursor")return ".cursor/skills";
  if(t==="windsurf")return s==="global"?".codeium/windsurf/skills":".windsurf/skills";
  return (s==="global"?GLOBAL_TARGET_PATHS:TARGET_PATHS)[t];
}
export function compatibility(kind:Kind,target:Target,scope:Scope) {
  const global=scope==="global";
  const result=(level:Level,base:string,extra:string[]=[])=>{
    const agent=kind==="agent" && level!=="unsupported";
    const native=agent?"native":"unsupported";
    return {kind,target,scope,base,level,limitations:extra,
      features:{independent: native,parallel:agent?"unknown":"unsupported",
        model:agent?(target==="codex"?"partial":"native"):"unsupported",
        tools:agent?(target==="claude"?"native":"partial"):"unsupported",
        activation:"unknown", rule:target==="claude"?"native":"unsupported",
        command:target==="claude"?"native":"unsupported", hook:target==="claude"?"native":"unsupported",
        mcp:target==="claude"&&!global?"native":"unsupported"},
      next:level==="unsupported"?"Choose a supported host and scope":agent
        ? "Start a new session. Ask the host to list the agent by name, then request a read-only review with permission."
        : "Restart the session and verify discovery in the host."};
  };
  if(kind==="profile"||kind==="bundle")return result("native",".skpm");
  if(target==="hermes"&&!global)return result("unsupported","",["global only"]);
  if(kind==="skill"){
    const level=["custom","harness","roo","windsurf"].includes(target)?"unknown":"native";
    return result(level,skillBase(target,scope),level==="unknown"?["File layout only, verify host support"]:[]);
  }
  if(kind==="agent"){
    if(target==="codex")return result("converted",".codex/agents",["Parent permissions apply. Tool allowlists and foreign models cannot be mapped."]);
    if(target==="claude")return result("native",".claude/agents");
    if(target==="opencode")return result("converted",global?".config/opencode/agents":".opencode/agents",["Only host-independent prompt definitions"]);
  }
  if(target==="claude"){
    if(kind==="rule")return result("native",".claude/rules");
    if(kind==="command")return result("native",".claude/commands");
    if(kind==="hook")return result("native",global?".claude/settings.json":".claude/settings.local.json");
    if(kind==="mcp"&&!global)return result("native",".mcp.json");
  }
  return result("unsupported","",["No verified adapter"]);
}
