import { parse } from "yaml";

export function readDescription(markdown:string):string|undefined {
  const header=/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(markdown)?.[1];
  if(!header) return;
  try {
    const value=parse(header,{maxAliasCount:0})?.description;
    if(typeof value==="string" && value.trim()) return value.trim().replace(/\s+/g," ");
  } catch {
    const value=/^description:[ \t]*(.+)$/m.exec(header)?.[1].trim();
    if(value && !/^[>|][-+]?/.test(value)) return value.replace(/^["']|["']$/g,"");
  }
}
