import { fail } from "@skillbrew/registry/v2";
import { refresh, selectRegistry, type ReadOptions } from "../lib/remote.js";
import { updateChannel } from "../engine/catalog.js";
import type { Context } from "../engine/transaction.js";

export async function update(ctx:Context,opts:ReadOptions&{url?:string;hostedOnly?:boolean;legacyOnly?:boolean}) {
  if(opts.offline)fail("OFFLINE","Update requires network");
  if(opts.hostedOnly&&(opts.url||opts.legacyOnly))fail("INPUT","Choose one registry");
  const hosted=opts.legacyOnly||opts.url?undefined:await updateChannel(ctx,!opts.dryRun);
  const skills=opts.hostedOnly?undefined:(await refresh(opts.url,opts)).skills.length;
  if(opts.url&&!opts.dryRun)selectRegistry(opts.url);
  return {skills,releases:hosted?.releases.length,withdrawn:hosted?.withdrawn.length,installations:"unchanged"};
}
