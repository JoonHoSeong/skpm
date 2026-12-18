import { execute, plan, summary, type Operation, type Resolve } from "../engine/planner.js";
import type { Context } from "../engine/transaction.js";
import { fail } from "@skillbrew/registry/v2";
export type ApplyOptions={dryRun?:boolean;check?:boolean;trust?:string;force?:boolean;expected?:string};

export async function applySelection(ctx:Context,ops:Operation[],resolve:Resolve,options:ApplyOptions) {
  const p=await plan(ctx,ops,resolve,options);
  const preview=Boolean(options.check||options.dryRun);
  if(!preview&&p.changes.length&&p.trust.length&&options.trust!==p.id)
    fail("TRUST","Review trust: "+p.trust.join(", "),"Check --dry-run and approve with --trust "+p.id);
  const transaction=preview?undefined:execute(ctx,p,options);
  return {...summary(p),transaction,preview};
}
