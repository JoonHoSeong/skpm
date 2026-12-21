"use client";

import {useI18n} from "@/lib/i18n";
import type { DraftRow, Preview } from "@/lib/publishing";
import type { Catalog } from "@/lib/catalog";
import type { Definition, Feed, Manifest, Target } from "@skillbrew/registry/contracts";

export function useLabel(){
  const {locale}=useI18n();
  return (ko:string,en:string,ja:string,zh:string)=>({ko,en,ja,zh})[locale];
}
export const button="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800";
export const primary="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50";
export const danger="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-900/40";
export const badge="mono inline-flex items-center rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";
export const input="min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-950 transition focus-visible:border-blue-500 focus-visible:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white";
export const panel="min-w-0 rounded-xl border border-zinc-200/90 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900";
export const muted="text-xs leading-5 text-zinc-600 dark:text-zinc-400";
export const code="mono max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-zinc-950 p-3 text-xs leading-5 text-zinc-100";
export type Workspace=Awaited<ReturnType<Catalog["workspace"]>>&{feed:Feed;bundled:Manifest[]};
export type Detail=Awaited<ReturnType<Catalog["draft"]>>;
export type PreviewData={manifest:Manifest;outputs:Preview[]};
export type Selected={def:Definition;detail?:Detail};
export type Legacy={
  id:string;name:string;description:string;descriptionKo?:string;descriptionJa?:string;descriptionZh?:string;
  author:string;targets:Target[];version:string;files:string[];
  repoUrl:string;source:string;sourcePath?:string;contentHash?:string;updatedAt:string;
};
export type Result={
  kind:Definition["kind"];id:string;ref:string;description:string;descriptionKo?:string;descriptionJa?:string;descriptionZh?:string;
  author:string;targets:Target[];version:string;
  source:string;date:string;upstream?:string;files:string[];manifest?:Manifest;url?:string;publisher?:string;
  permissions:string[];legacy?:Legacy;
};
export type {DraftRow};
export class HttpError extends Error{
  constructor(public status:number,message:string){super(message)}
}
export async function request<T>(path:string,body?:unknown):Promise<T>{
  const r=await fetch(path,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});
  if(!r.ok)throw new HttpError(r.status,(await r.json().catch(()=>({}))).error??"HTTP "+r.status);
  return r.json();
}
export const api=<T,>(body:unknown)=>request<T>("/api/catalog",body);
export function saveFile(name:string,data:unknown) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.download=name;a.href=url;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),500);
}
export function differences(a:string,b:string){
  if(a===b)return "";
  const x=a.split("\n"),y=b.split("\n");
  let start=0;
  while(start<Math.min(x.length,y.length)&&x[start]===y[start]) start++;
  let end=0;
  while(end<Math.min(x.length,y.length)-start&&x[x.length-end-1]===y[y.length-end-1])end++;
  return ["@@ "+(start+1)+" @@",...x.slice(start,x.length-end).map(l=>"- "+l),...y.slice(start,y.length-end).map(l=>"+ "+l)].join("\n");
}
export function Diff({before,after}:{before:Definition|null;after:Definition}){
  const l=useLabel();
  const paths=Array.from(new Set([...Object.keys(before?.files??{}),...Object.keys(after.files)]));
  const fields=(d:Definition|null)=>d?JSON.stringify({...d,files:undefined},null,2):"";
  const meta=differences(fields(before),fields(after));
  return <div className="space-y-2">
    {meta&&<details><summary>{l("메타데이터","Metadata","メタデータ","元数据")}</summary><pre className={code}>{meta}</pre></details>}
    {paths.filter(p=>before?.files[p]!==after.files[p]).map(p=><details key={p}>
      <summary className="mono break-all text-sm">{p}</summary>
      <pre className={code}>{differences(before?.files[p]??"",after.files[p]??"")}</pre>
    </details>)}
  </div>;
}
