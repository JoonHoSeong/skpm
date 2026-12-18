"use client";

import {useState} from "react";
import { Definition, withPackageId, checkPath, kinds, keyOf, SUPPORTED_TARGETS, type Channel, type Kind } from "@skillbrew/registry/contracts";
import {renderMarkdown} from "@/lib/markdown";
import {api,button,code,Diff,HttpError,input,muted,panel,primary,request,saveFile,useLabel,
  type Detail,type PreviewData,type Selected,type Workspace} from "./ui";

export function template(kind:Kind,id="example"){
  switch(kind){
    case "agent": return {"AGENT.md":"---\nname: "+id+"\ndescription: Review supplied changes\ntools: Read, Grep, Glob\n---\nReview the supplied diff."};
    case "skill":return {"SKILL.md":"---\nname: "+id+"\ndescription: Review project conventions\n---\n# "+id+"\n"};
    case "rule":return {"RULE.md":"# "+id+"\n"};
    case "command":return {"COMMAND.md":"# "+id+"\n"};
    case "mcp":return {"mcp.json":JSON.stringify({command:"example",args:[],env:["API_KEY"]},null,2)};
    case "hook":return {"hook.json":JSON.stringify({command:"example",args:[],event:"Stop"},null,2)};
    default:return {"profile.json":JSON.stringify({schemaVersion:2,name:id,items:[]},null,2)};
  }
}
export function emptyDefinition(workspace:Workspace,kind:Kind):Definition {
  return Definition.parse({source:workspace.role==="admin"?"community":workspace.personal,kind,id:"example",author:workspace.username,
    version:"1.0.0",description:"New package",license:"MIT",revision:"0".repeat(64),targets:kind==="skill"?["codex","claude"]:["claude"],files:template(kind)});
}
type Props={selection:Selected;workspace:Workspace;refresh:()=>Promise<void>;exit:()=>void;channel:Channel};
export default function Editor({selection,workspace,refresh,exit,channel}:Props){
  const l=useLabel(),admin=workspace.role==="admin";
  const [detail,setDetail]=useState(selection.detail);
  const [def,setDef]=useState(selection.def);
  const [advanced,setAdvanced]=useState(()=>advancedJson(selection.def));
  const [file,setFile]=useState(Object.keys(selection.def.files)[0]);
  const [filename,setFilename]=useState("");
  const [review,setReview]=useState<PreviewData|null>(null);
  const [reason,setReason]=useState("");
  const [server,setServer]=useState<Detail|null>(null);
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  const [policy,setPolicy]=useState(detail?.policy??"maintain"),[auto,setAuto]=useState(Boolean(detail?.auto_publish));
  const [oldVersion,setOldVersion]=useState(""),[patch,setPatch]=useState("");
  const [confirm,setConfirm]=useState(""),[showRemove,setShowRemove]=useState(false);
  const [sync,setSync]=useState("");
  const [dirty,setDirty]=useState(!selection.detail);
  const key=keyOf(def),status=detail?.status,archived=status==="deleted"||status==="archived";
  const editable=!archived&&(admin||status!=="submitted");
  const owner=detail?.owner===workspace.username;
  const dependencies=workspace.feed.releases.filter(m=>m.dependencies.some(d=>d.startsWith(key+"@")));
  const published=workspace.feed.releases.find(m=>keyOf(m)===key&&m.channel===channel);
  const files=Object.keys(def.files);
  const needsReview=!review||dirty||review.manifest.digest!==detail?.digest;
  function advancedJson(d:Definition) {
    return JSON.stringify({revision:d.revision,upstream:d.upstream,requires:d.requires,dependencies:d.dependencies,permissions:d.permissions,overrides:d.overrides},null,2);
  }
  function full(){
    const {revision,upstream,requires,dependencies,permissions,overrides}=JSON.parse(advanced);
    return Definition.parse({...def,revision,upstream,requires,dependencies,permissions,overrides});
  }
  function change(fields:Partial<Definition>){
    if(fields.id!==undefined){
      const next=withPackageId(def,fields.id);
      setDef(next);
      if(advanced===advancedJson(def))setAdvanced(advancedJson(next));
    }else setDef({...def,...fields});
    setReview(null);setDirty(true);setMessage("");
  }
  function replace(row:Detail){
    setDetail(row);setDef(row.def);setAdvanced(advancedJson(row.def));setDirty(false);
    setFile(Object.keys(row.def.files)[0]);setServer(null);setReview(null);setShowRemove(false);
    setPolicy(row.policy);setAuto(Boolean(row.auto_publish));setConfirm("");setSync("");
  }
  async function run(action:string,extra:Record<string,unknown>={}){
    setMessage("");setBusy(true);
    try{
      if(action==="export"){saveFile(def.id+".json",full());return}
      if(action==="preview"){setReview(await api<PreviewData>({action,def:full()}));return}
      if(!reason.trim())throw Error(l("변경 사유를 적어 주세요.","Enter a reason.","変更理由を入力してください。","请填写变更原因。"));
      const payload={action,key,base:detail?.rev??0,reason,channel,...extra};
      const result=await api<{status:string}>({...payload,
        ...(action==="save"||extra.choice==="merge"?{def:full()}:{}),
        ...(action==="sync"?{def:Definition.parse(JSON.parse(sync))}:{}),
        ...(action==="publish"?{digest:review?.manifest.digest}:{})});
      await refresh();
      if(result.status==="purged"){exit();return}
      replace(await request<Detail>("/api/catalog?key="+encodeURIComponent(key)));
      setMessage(l("반영됨","Saved","反映済み","已更新")+" · "+result.status);
    }catch(e){
      setMessage(String(e).slice(0,520));
      if(e instanceof HttpError&&e.status===409)
        setServer(await request<Detail>("/api/catalog?key="+encodeURIComponent(key)).catch(()=>null));
    }finally{setBusy(false)}
  }
  const field=(key:"source"|"id"|"author"|"description"|"license"|"version"|"minCli"|"notes",label:string,disabled=false)=>
    <label className="grid min-w-0 gap-1 text-xs font-medium">{label}
      <input className={input} value={def[key]} disabled={disabled} onChange={e=>change({[key]:e.target.value})}/>
    </label>;
  return <section className={panel+" mt-5 space-y-4 text-sm"} aria-label="Package editor">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="break-all text-lg font-bold">{key} {detail&&" · r"+detail.rev+" · "+status}</h2>
      <button className={button} onClick={exit}>{l("목록으로","Back","一覧へ","返回列表")}</button>
    </div>
    <fieldset disabled={busy||!editable} className="grid min-w-0 gap-3 sm:grid-cols-3">
      {field("source",l("공급원","Source","提供元","来源"),!admin||!!detail)}
      <label className="grid gap-1 text-xs">{l("유형","Type","種類","类型")}
        <select className={input} value={def.kind} disabled={!!detail} onChange={e=>{
          const kind=e.target.value as Kind;
          const next=emptyDefinition(workspace,kind);
          if(!window.confirm(l("파일을 새 유형의 템플릿으로 교체할까요?","Replace files with the new template?","テンプレートに置き換えますか？","替换为新模板？")))return;
          change({kind,files:next.files,targets:next.targets});setFile(Object.keys(next.files)[0]);
        }}>{kinds.map(k=><option key={k}>{k}</option>)}</select>
      </label>
      {field("id","ID",!!detail)}
      {field("version",l("버전","Version","バージョン","版本"))}
      {field("author",l("원저자","Author","原作者","原作者"))}
      {field("license",l("라이선스","License","ライセンス","许可"))}
      {field("description",l("설명","Description","説明","描述"))}
      {field("minCli",l("최소 CLI","Minimum CLI","最小 CLI","最低 CLI"))}
      {field("notes",l("변경 내역","Release notes","変更履歴","更新说明"))}
      <fieldset className="flex flex-wrap gap-3 sm:col-span-3">
        <legend className="mb-2">{l("지원 도구","Supported hosts","対応ツール","支持的工具")}</legend>
        {SUPPORTED_TARGETS.map(t=><label key={t}><input type="checkbox" checked={def.targets.includes(t)}
          onChange={e=>change({targets:e.target.checked?[...def.targets,t]:def.targets.filter(v=>v!==t)})}/> {t}</label>)}
      </fieldset>
      <details className="sm:col-span-3"><summary>{l("출처, 권한, 의존성, 호스트별 예외","Origin, permissions, dependencies, overrides","提供元、権限、依存、例外","来源、权限、依赖、覆盖配置")}</summary>
        <textarea className={input+" mono mt-2 h-44 w-full"} aria-label="JSON" value={advanced} onChange={e=>{setAdvanced(e.target.value);setDirty(true);setReview(null)}}/>
      </details>
      <div className="grid min-w-0 gap-3 sm:col-span-3 md:grid-cols-[14rem_1fr]">
        <div className="flex min-w-0 flex-col gap-1">
          {files.map(f=><button className={button+" break-all text-left "+(file===f?"text-blue-600 dark:text-blue-300":"")} key={f} aria-pressed={f===file} onClick={()=>setFile(f)}>{f}</button>)}
          <input className={input+" mt-2"} aria-label="Relative file path" value={filename} placeholder="references/guide.md" onChange={e=>setFilename(e.target.value)}/>
          <button className={button} disabled={!filename} onClick={()=>{
            try{checkPath(filename);if(filename in def.files)throw Error("Duplicate");
              change({files:{...def.files,[filename]:""}});setFile(filename);setFilename("")}catch(e){setMessage(String(e))}
          }}>{l("파일 추가","Add file","ファイル追加","添加文件")}</button>
          <button className={button} disabled={files.length<2} onClick={()=>{
            const rest={...def.files};delete rest[file];change({files:rest});setFile(Object.keys(rest)[0]);
          }}>{l("선택 파일 제외","Remove from draft","下書きから外す","移出草稿")}</button>
        </div>
        <textarea spellCheck={false} aria-label={file} className={input+" mono min-h-80 w-full"} value={def.files[file]??""} onChange={e=>change({files:{...def.files,[file]:e.target.value}})}/>
      </div>
    </fieldset>
    <details><summary>{l("안전한 미리보기","Safe preview","安全なプレビュー","安全预览")}</summary>
      <div className="max-h-80 overflow-auto break-words">{renderMarkdown((def.files[file]??"").slice(0,50000))}</div>
    </details>
    <details><summary>{l("최근 게시본과 비교","Compare with last release","直近の公開版と比較","与最近版本比较")}</summary>
      <Diff before={detail?.latest??null} after={def}/>
    </details>
    <fieldset disabled={busy} className="grid min-w-0 gap-3 rounded-lg border border-blue-200/70 bg-blue-50/40 p-3 dark:border-blue-900/50 dark:bg-blue-950/20">
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-blue-900 dark:text-blue-200">
        <span className="rounded bg-blue-100 px-2 py-0.5 dark:bg-blue-900/60">1. {l("사유 입력 · 초안 저장","Reason & Save draft","理由・下書き保存","原因与保存草稿")}</span>
        <span>→</span>
        <span className="rounded bg-blue-100 px-2 py-0.5 dark:bg-blue-900/60">2. {l("대상별 변환 검사","Validate outputs","出力を検証","验证输出")}</span>
        <span>→</span>
        <span className="rounded bg-blue-100 px-2 py-0.5 dark:bg-blue-900/60">3. {admin?l("채널 게시","Publish to channel","チャンネル公開","发布到频道"):l("공용 등록 요청","Submit for review","公開申請","申请发布")}</span>
      </div>
      <label className="grid gap-1 text-xs font-medium">{l("변경 사유","Reason","変更理由","变更原因")}<input className={input} placeholder={l("예: 신규 등록, 설명 보완, 보안 규칙 수정","e.g. Initial release, update instructions","例: 新規登録、説明更新","例：初始发布、更新说明")} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      <div className="flex flex-wrap gap-2">
        <button className={button} onClick={()=>run("export")}>{l("JSON 내보내기","Export JSON","JSON 書き出し","导出 JSON")}</button>
        {editable&&status!=="conflict"&&<button className={primary} onClick={()=>run("save")}>{l("초안 저장","Save draft","下書き保存","保存草稿")}</button>}
        <button className={button} onClick={()=>run("preview")}>{l("대상별 변환 검사","Validate outputs","出力を検証","验证目标输出")}</button>
        {detail&&owner&&!admin&&editable&&<button className={button} disabled={dirty} onClick={()=>run("submit")}>{l("공용 등록 요청","Submit for review","公開申請","申请发布")}</button>}
        {admin&&status==="submitted"&&<>
          <button className={button} onClick={()=>run("approve")}>{l("승인","Approve","承認","批准")}</button>
          <button className={button} onClick={()=>run("reject")}>{l("반려","Reject","却下","拒绝")}</button>
        </>}
      </div>
      {review&&<div className="grid gap-2">
        <p className="mono break-all">{review.manifest.digest}</p>
        {review.outputs.map(o=><details key={o.target+o.scope}><summary>{o.target} · {o.scope} · {o.level} · {o.trust.length} {l("검토 항목","trust checks","要確認","待确认")}</summary>
          <pre className={code}>{JSON.stringify(o,null,2)}</pre>
        </details>)}
      </div>}
      {admin&&detail&&!archived&&<>
        <div className="flex flex-wrap items-center gap-2">
          <button className={primary} disabled={needsReview||status==="conflict"||status==="submitted"} onClick={()=>run("publish")}>{channel} · {l("검토한 버전 게시","Publish reviewed version","検証済みの版を公開","发布已审核版本")}</button>
          {published&&<button className={button} onClick={()=>run("withdraw")}>{published.version} · {l("배포 중단","Withdraw","配布停止","停止分发")}</button>}
        </div>
        <details><summary>{l("원본 추적과 충돌 해결","Source tracking and conflicts","提供元追跡と競合","来源跟踪和冲突")}</summary>
          <div className="my-2 grid gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Tracking policy" className={input} value={policy} onChange={e=>{setPolicy(e.target.value as Detail["policy"]);setAuto(false)}}>
                <option value="maintain">{l("수정 유지","Maintain edits","編集を維持","保留修改")}</option>
                <option value="follow">{l("원본 추적","Follow source","提供元を追跡","跟踪上游")}</option>
                <option value="pin">{l("리비전 고정","Pin revision","固定","固定版本")}</option>
              </select>
              <label><input type="checkbox" checked={auto} disabled={policy!=="follow"} onChange={e=>setAuto(e.target.checked)}/> {l("안전한 동기화 시 자동 게시","Publish safe syncs","安全な同期を自動公開","自动发布安全同步")}</label>
              <button className={button} onClick={()=>run("policy",{policy,autoPublish:auto})}>{l("정책 저장","Save policy","方針を保存","保存策略")}</button>
            </div>
            <textarea className={input+" mono h-24"} aria-label="Upstream JSON" placeholder="Upstream JSON" value={sync} onChange={e=>setSync(e.target.value)}/>
            <button className={button} disabled={!sync||dirty} onClick={()=>run("sync")}>{l("원본 동기화","Sync upstream","同期","同步上游")}</button>
            {detail.pending&&<>
              <p>{detail.conflicts.join(", ")}</p>
              <Diff before={detail.origin} after={detail.pending}/>
              <Diff before={detail.def} after={detail.pending}/>
              {["origin","keep","merge"].map(choice=><button key={choice} className={button} onClick={()=>run("resolve",{choice})}>{choice}</button>)}
            </>}
          </div>
        </details>
        {detail.versions.length>0&&<details><summary>{l("이전 버전을 패치로 재게시","Reissue a previous release","以前の版を再公開","重新发布历史版本")}</summary>
          <select className={input} aria-label="Prior version" value={oldVersion} onChange={e=>setOldVersion(e.target.value)}>
            <option value="">Version</option>{detail.versions.map(v=><option key={v.version}>{v.version}</option>)}
          </select>
          <input className={input} aria-label="New patch" placeholder="1.2.3" value={patch} onChange={e=>setPatch(e.target.value)}/>
          <button className={button} disabled={!oldVersion||!patch} onClick={()=>run("republish",{version:oldVersion,patch,digest:detail.versions.find(v=>v.version===oldVersion)?.digest})}>{l("재게시","Republish","再公開","重新发布")}</button>
        </details>}
      </>}
      {detail&&<>
        {archived&&<button className={button} onClick={()=>run("restore")}>{l("초안으로 복원","Restore draft","復元","恢复草稿")}</button>}
        {(!archived||status==="deleted")&&<button className={button} onClick={()=>setShowRemove(!showRemove)}>{l("삭제 영향 확인","Review removal","削除の影響","查看删除影响")}</button>}
        {showRemove&&<div className="space-y-2 rounded-lg border border-red-300 p-3">
          <p className="break-all">{key} · {detail.owner} · {detail.versions.length?"public":"private"} · {detail.versions.map(v=>v.version).join(", ")}</p>
          <p>{l("설치본은 유지됩니다. 게시 이력이 있으면 복구 가능한 보관으로 처리합니다.","Installed copies remain. Published packages are archived.","インストール済みのファイルを残し、公開履歴がある場合は保管します。","保留安装副本。有发布历史时归档。")}</p>
          <p>{l("의존 패키지","Dependents","依存元","依赖方")} · {dependencies.map(keyOf).join(", ")||"0"}</p>
          {status==="deleted"?<>
            <input className={input} aria-label="Confirm package id" placeholder={key} value={confirm} onChange={e=>setConfirm(e.target.value)}/>
            <button className={button} disabled={confirm!==key} onClick={()=>run("purge",{confirm})}>{l("영구 삭제","Delete permanently","完全削除","永久删除")}</button>
          </>:<button className={button} disabled={!!dependencies.length||(!admin&&!!detail.versions.length)} onClick={()=>run(detail.versions.length?"archive":"delete")}>{detail.versions.length?l("보관","Archive","保管","归档"):l("삭제","Delete","削除","删除")}</button>}
        </div>}
      </>}
    </fieldset>
    {message&&<p role="status" className="break-words rounded-md border p-3">{message}</p>}
    {server&&<div><h3>{l("서버 변경 사항","Server changes","サーバーの変更","服务器更改")}</h3><Diff before={def} after={server.def}/>
      <button className={button} onClick={()=>replace(server)}>{l("서버 버전 불러오기","Load server revision","サーバー版を読み込む","加载服务器版本")}</button>
    </div>}
  </section>;
}
