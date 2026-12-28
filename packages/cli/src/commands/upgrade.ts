import { execute, plan, summary, type Operation, type Resolve } from "../engine/planner.js";
import type { Context } from "../engine/transaction.js";
import { fail } from "@skillbrew/registry/v2";
export type ApplyOptions={dryRun?:boolean;check?:boolean;trust?:string;force?:boolean;expected?:string;yes?:boolean};

function isSafePinnedSkillOneLine(p:Awaited<ReturnType<typeof plan>>,options:ApplyOptions):boolean {
  if(!options.yes)return false;
  if(!p.items.every(i=>i.ref.split(":")[1]==="skill" && i.warnings.length===0))return false;
  return p.trust.every(t=>/^[^:\s]+:skill:[^\s]+ Verified upstream files: /.test(t));
}

export async function applySelection(ctx:Context,ops:Operation[],resolve:Resolve,options:ApplyOptions) {
  const p=await plan(ctx,ops,resolve,options);
  const preview=Boolean(options.check||options.dryRun);
  const safeOneLine=isSafePinnedSkillOneLine(p,options);
  if(!preview&&p.changes.length&&p.trust.length&&options.trust!==p.id&&!safeOneLine)
    fail("TRUST","Review trust: "+p.trust.join(", "),"Check --dry-run and approve with --trust "+p.id);
  const execOpts=safeOneLine?{...options,trust:p.id}:options;
  const transaction=preview?undefined:execute(ctx,p,execOpts);
  return {...summary(p),transaction,preview};
}
