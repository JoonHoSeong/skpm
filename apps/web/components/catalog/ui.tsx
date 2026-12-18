"use client";

import {useI18n} from "@/lib/i18n";
import type { DraftRow, Preview } from "@/lib/publishing";
import type { Catalog } from "@/lib/catalog";
import type { Definition, Feed, Manifest, Target } from "@skillbrew/registry/contracts";

export function useLabel(){
  const {locale}=useI18n();
  return (ko:string,en:string,ja:string,zh:string)=>({ko,en,ja,zh})[locale];
}
export const button="rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium hover:bg-zinc-100 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";
export const primary="rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50";
export const input="min-w-0 rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-950 focus-visible:outline-blue-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white";
export const panel="min-w-0 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900";
export const muted="text-xs leading-5 text-zinc-600 dark:text-zinc-400";
export const code="mono max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-zinc-950 p-3 text-xs leading-5 text-zinc-100";
export type Workspace=Awaited<ReturnType<Catalog["workspace"]>>&{feed:Feed;bundled:Manifest[]};
export type Detail=Awaited<ReturnType<Catalog["draft"]>>;
export type PreviewData={manifest:Manifest;outputs:Preview[]};
export type Selected={def:Definition;detail?:Detail};
export type Legacy={
  id:string;name:string;description:string;author:string;targets:Target[];version:string;files:string[];
  repoUrl:string;source:string;sourcePath?:string;contentHash?:string;updatedAt:string;
};
export type Result={
  kind:Definition["kind"];id:string;ref:string;description:string;author:string;targets:Target[];version:string;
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
