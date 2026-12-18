import type { Skill } from "@skillbrew/registry";
import { PORTABLE_SKILL_TARGETS } from "@skillbrew/registry";
import { localizedDescription, detectLocale } from "../lib/locale.js";
import { skillBase } from "@skillbrew/registry/v2";

export function infoText(skill:Skill,lang?:string) {
  const loc=localizedDescription(skill,detectLocale(lang));
  const lines=[skill.name+" v"+skill.version+" by "+skill.author];
  if(loc)lines.push(loc.label+" "+loc.text);
  lines.push("EN "+skill.description,skill.longDescription??"",skill.repoUrl,skill.tags.join(", "),"Portable "+PORTABLE_SKILL_TARGETS.join(", "));
  for(const t of skill.targets)lines.push(t+" "+(skillBase(t,"project")||"--dir")+"/"+skill.id);
  return lines.concat(skill.files).join("\n");
}
