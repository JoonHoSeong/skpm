import { cliVersion, SUPPORTED_TARGETS, Definition, sha } from "./artifact";
import { presets } from "./selections";
import selected from "./ecc-selected.json";

const reviewer = [
  "---",
  "name: review-helper",
  "description: Review the supplied diff for regressions, including Django ORM and migration issues.",
  "---",
  "Review only the supplied text. Do not use tools, run commands, call other agents, or edit files.",
  "Report reproducible findings in priority order with file and line evidence and one regression test.",
  "For Django check authorization, query counts, migration compatibility and transaction boundaries.",
  "If no problem is supported by the evidence, say so and identify untested paths.", "",
].join("\n");
const django={...presets.find(p=>p.name==="backend")!,name:"django"};
const bundle=JSON.stringify(django,null,2);
export const builtins:Definition[]=[
  Definition.parse({source:"skillbrew",kind:"agent",id:"review-helper",version:"1.0.0",author:"Skillbrew",
    description:"Review a supplied diff for regressions and Django migration risks. Host permissions are inherited.",
    license:"MIT",targets:["codex","claude","opencode"],revision:sha(reviewer),files:{"AGENT.md":reviewer}}),
  ...selected.map(d=>Definition.parse(d)),
  Definition.parse({source:"skillbrew",kind:"bundle",id:"django",version:"1.0.0",author:"Skillbrew",
    description:"Global Codex review agent and project Django patterns. Pinned versions.",
    license:"MIT",targets:["codex"],revision:sha(bundle),files:{"profile.json":bundle},
    dependencies:django.items.map(i=>i.ref+"@"+i.pin)}),
];
export function metaDefinition(text:string) {
  return Definition.parse({source:"skillbrew",id:"skillbrew",kind:"skill",version:cliVersion,
    revision:sha(text),targets:SUPPORTED_TARGETS,author:"Skillbrew",description:"Skillbrew meta skill",
    license:"MIT",files:{"SKILL.md":text}});
}
