import { fail, keyOf, type Kind, type Scope, type Target } from "@skillbrew/registry/v2";
import { list } from "./list.js";
import type { Context } from "../engine/transaction.js";
import type { Operation } from "../engine/planner.js";

export function selected(ctx:Context,action:Operation["action"],ids:string[],kind:Kind,scope:Scope,targets?:Target[]) {
  const entries=list(ctx,kind,scope,targets,ids);
  for(const id of ids){
    const matched=entries.filter(e=>e.id===id||keyOf(e)===id);
    if(!matched.length)fail("INPUT","Missing installation: "+id);
    const keys=new Set(matched.map(keyOf));
    if(keys.size>1)fail("INPUT","Choose: "+[...keys].join(", "));
    if(targets?.some(t=>!matched.some(e=>e.target===t)))fail("INPUT","Missing target for "+id);
  }
  return entries.map(e=>({action,ref:keyOf(e),scope,kind,target:e.target}));
}
