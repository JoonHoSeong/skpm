"use client";

import { useState, type InputHTMLAttributes } from "react";
import { checkPaths, type Definition } from "@skillbrew/registry/contracts";
import type { ImportItem } from "@/lib/imports";
import { api,button,input,muted,primary,useLabel } from "./ui";

export default function Importer({open,refresh,admin,defaultOpen=false}:{open:(d:Definition)=>void;refresh:()=>void;admin:boolean;defaultOpen?:boolean}){
  const l=useLabel(),[items,setItems]=useState<ImportItem[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [results,setResults]=useState<Record<number,string>>({});
  const [repo,setRepo]=useState(""),[commit,setCommit]=useState(""),[path,setPath]=useState(""),[source,setSource]=useState("community");
  const saved=l("저장됨","Saved","保存済み","已保存");
  const folder={webkitdirectory:""} as InputHTMLAttributes<HTMLInputElement>;
  async function load(files?:File[]){
    setError("");setBusy(true);setResults({});setItems([]);
    try{
      let body:object;
      if(files){
        if(!files.length||files.length>100||files.reduce((n,f)=>n+f.size,0)>1048576)throw Error("1 MiB / 100 files");
        if(files.length===1&&/\.zip$/i.test(files[0].name)){
          const zip=await new Promise<string>((resolve,reject)=>{
            const reader=new FileReader();
            reader.onerror=()=>reject(reader.error);
            reader.onload=()=>resolve(String(reader.result).split(",")[1]);
            reader.readAsDataURL(files[0]);
          });
          body={zip};
        }else{
          const names=files.map(f=>f.webkitRelativePath||f.name);
          checkPaths(names);
          if(names.some(p=>p.split("/").some(part=>part.startsWith(".")||part==="node_modules"||/\.(pem|key|p12)$/i.test(part))))throw Error("Remove hidden files, private keys and node_modules");
          const selected=await Promise.all(files.map(async(f,i)=>[names[i],new TextDecoder("utf-8",{fatal:true}).decode(await f.arrayBuffer())]));
          body={files:Object.fromEntries(selected)};
        }
      }else body={git:{repo,commit,path}};
      setItems(await api<ImportItem[]>({action:"import",source,...body}));
    }catch(e){setError(String(e))}finally{setBusy(false)}
  }
  async function batch(){
    setBusy(true);
    for(const [i,item] of items.entries()){
      if(!("def" in item)||results[i]===saved)continue;
      let state=saved;
      try{await api({action:"save",base:0,def:item.def,reason:"Manual import"})}
      catch(e){state=String(e)}
      setResults(prev=>({...prev,[i]:state}));
    }
    setBusy(false);refresh();
  }
  return <details open={defaultOpen} className="my-4 rounded-xl border border-zinc-200 bg-white p-4 text-sm shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
    <summary className="cursor-pointer font-semibold">{l("파일·폴더·ZIP·GitHub 가져오기","Import files, folders, ZIP or GitHub","ファイル・フォルダー・ZIP・GitHub から読み込む","从文件、文件夹、ZIP 或 GitHub 导入")}</summary>
    <p className={muted+" my-3"}>{l("검토한 텍스트만 업로드하세요. 비밀값을 제거하세요. 100개, 합계 1 MiB까지 지원합니다.","Upload reviewed text only. Remove secrets. Up to 100 files and 1 MiB total.","機密情報を除いたテキストのみ。最大100件、合計1 MiB。","只上传已审阅且无密钥的文本。最多 100 个文件，共 1 MiB。")}</p>
    {admin&&<label>Source <input className={input} value={source} onChange={e=>setSource(e.target.value)}/></label>}
    <fieldset disabled={busy} className="mt-3 grid gap-3">
      {[false,true].map(dir=><label key={String(dir)} className="grid gap-1">{dir?l("폴더","Folder","フォルダー","文件夹"):l("파일 또는 ZIP","Files or ZIP","ファイルまたは ZIP","文件或 ZIP")}
        <input className={input+" w-full"} type="file" multiple {...(dir?folder:{})} onChange={e=>{void load(Array.from(e.target.files??[]));e.target.value=""}}/>
      </label>)}
      <div className="grid gap-2 sm:grid-cols-3">
        <input className={input} aria-label="GitHub repo" value={repo} placeholder="owner/repo" onChange={e=>setRepo(e.target.value)}/>
        <input className={input} aria-label="Git commit" value={commit} placeholder="Git commit SHA" onChange={e=>setCommit(e.target.value)}/>
        <input className={input} aria-label="Git subdirectory" value={path} placeholder="skills/example" onChange={e=>setPath(e.target.value)}/>
      </div>
      <button className={button} disabled={!repo||commit.length!==40} onClick={()=>load()}>{l("GitHub에서 읽기","Fetch GitHub files","GitHub から読み込み","从 GitHub 读取")}</button>
      {items.map((item,i)=><div key={i} className="flex flex-wrap items-center gap-2 break-all">
        <span>{item.name}</span>{"def" in item?<button className={button} onClick={()=>open(item.def)}>{l("편집","Edit","編集","编辑")}</button>:<span>{item.error}</span>}
        <span role="status">{results[i]}</span>
      </div>)}
      {items.length>0&&<button className={primary} onClick={batch}>{l("미저장 항목만 초안으로 저장","Save unsaved items as drafts","未保存分を下書きとして保存","将未保存项存为草稿")}</button>}
    </fieldset>
    {error&&<p role="alert">{error}</p>}
  </details>;
}
