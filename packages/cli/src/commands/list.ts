import { keyOf, type Kind, type Scope, type Target } from "@skillbrew/registry/v2";
import { installed } from "../engine/planner.js";
import type { Context } from "../engine/transaction.js";

export function list(ctx:Context,kind?:Kind,scope?:Scope,targets?:Target[],ids?:string[]) {
  return installed(ctx).filter(e=>(!kind||kind===e.kind)&&(!scope||scope===e.scope)&&
    (!targets||targets.includes(e.target))&&(!ids?.length||ids.includes(e.id)||ids.includes(keyOf(e))));
}
