"use client";

import {coverage,descriptions,seed,usable,type Dictionary} from "@skillbrew/registry/descriptions";
import Link from "next/link";
import { useEffect,useState,useMemo,useCallback } from "react";
import { Definition, accessSummary, keyOf, mappedLegacy, withPackageId, kinds, SUPPORTED_TARGETS, type Channel,type Kind,type Manifest,type Target } from "@skillbrew/registry/contracts";
import { compatibility } from "@skillbrew/registry/hosts";
import { api,badge,button,code,danger,input,muted,panel,primary,request,saveFile,useLabel,type Detail,type Legacy,type Result,type Selected,type Workspace } from "./ui";
import { HelpAssistant } from "@/components/HelpAssistant";
import { StatsBar } from "@/components/StatsBar";
import { useI18n, type Locale } from "@/lib/i18n";
import { installCli, registerMetaSkill } from "@/lib/commands";
import type { FollowupState } from "@/lib/followup";
import Editor,{emptyDefinition} from "./Editor";
import Importer from "./Importer";
import { useV3Catalog } from "./useV3Catalog";

const pageSize=16;
const names:Record<Kind,string>={skill:"Skills",agent:"Agents",rule:"Rules",command:"Commands",hook:"Hooks",mcp:"MCP",bundle:"Bundles",profile:"Profiles"};
function repoLabel(upstream?:string){
  if(!upstream)return "";
  try{
    const u=new URL(upstream);
    if(u.hostname==="github.com"){
      const parts=u.pathname.split("/").filter(Boolean);
      if(parts.length>=2)return parts[0]+"/"+parts[1];
    }
    return u.hostname;
  }catch{return ""}
}
function results(ws:Workspace|null,channel:Channel,legacy:Legacy[],staticItems:Manifest[],meta?:Manifest, v3Items:Result[]=[]) {
  const byId=new Map<string,Result>();
  const mapped=new Map<string,string>();
  const legacyBySkillKey=new Map<string,string>();
  for(const s of legacy) {
    const ref="legacy:skill:"+s.id;
    const v2=mappedLegacy(s);
    if(v2)mapped.set(v2,ref);
    const repo=repoLabel(s.repoUrl).toLowerCase();
    const idKey=s.id.toLowerCase();
    if(repo&&!legacyBySkillKey.has(`${repo}:${idKey}`))legacyBySkillKey.set(`${repo}:${idKey}`,ref);
    if(!legacyBySkillKey.has(idKey))legacyBySkillKey.set(idKey,ref);
    byId.set(ref,{...s,kind:"skill",source:s.source,ref,upstream:s.repoUrl,date:s.updatedAt,legacy:s,permissions:[]});
  }
  function add(m:Manifest,url?:string,date="",publisher?:string) {
    const ref=keyOf(m);
    let old=byId.get(mapped.get(ref)??"");
    if(!old&&m.kind==="skill"){
      const repo=repoLabel(m.upstream).toLowerCase();
      const idKey=m.id.toLowerCase();
      const candRef=(repo?legacyBySkillKey.get(`${repo}:${idKey}`):undefined)??legacyBySkillKey.get(idKey);
      const candidate=candRef?byId.get(candRef):undefined;
      if(candidate){
        const candRepo=repoLabel(candidate.upstream).toLowerCase();
        if(!repo||!candRepo||candRepo===repo)old=candidate;
      }
    }
    const description=usable(m.description)?m.description:old?.description??m.description;
    const mergedDate=date||old?.date||"";
    const descriptionKo=old?.descriptionKo;
    const descriptionJa=old?.descriptionJa;
    const descriptionZh=old?.descriptionZh;
    if(m.kind==="skill"&&old)byId.delete(old.ref);
    byId.set(ref,{...m,description,descriptionKo,descriptionJa,descriptionZh,permissions:accessSummary(m),ref,manifest:m,url,date:mergedDate,publisher,files:Object.keys(m.hashes)});
  }
  for(const m of staticItems)add(m);
  if(!ws)return [...byId.values()];
  for(const m of ws.bundled)add(m);
  if(meta)add(meta,"/api/meta");
  for(const ch of new Set(["stable",channel])){
    for(const w of ws.feed.withdrawn)if(w.channel===ch){byId.delete(w.key);byId.delete(mapped.get(w.key)??"")}
    for(const m of ws.feed.releases)if(m.channel===ch)add(m,m.url,m.publishedAt,m.publisher);
  }
  // Add v3 catalog items (public releases)
  for (const v3 of v3Items) {
    if (v3.manifest) {
      const ref = keyOf(v3.manifest);
      if (!byId.has(ref)) {
        byId.set(ref, v3);
      }
    }
  }
  return [...byId.values()];
}

export default function CatalogApp({initialKind="skill",initialView="catalog",adminMode=false}:{initialKind?:Kind;initialView?:string;adminMode?:boolean}){
  const l=useLabel();
  const {t,locale}=useI18n();
  const [ws,setWs]=useState<Workspace|null>(null),[legacy,setLegacy]=useState<Legacy[]>([]),[staticItems,setStaticItems]=useState<Manifest[]>([]);
  const [translations,setTranslations]=useState<Dictionary>({});
  const [meta,setMeta]=useState<Manifest>();
  const [initCopied,setInitCopied]=useState(false);
  const [kind,setKind]=useState<Kind>(initialKind),[view,setView]=useState(initialView);
  const [search,setSearch]=useState(""),[sort,setSort]=useState("source"),[repoQuery,setRepoQuery]=useState(""),[aiKeywords,setAiKeywords]=useState<string[]>([]),[picks,setPicks]=useState<string[]>([]);
  const [target,setTarget]=useState<Target>("codex"),[scope,setScope]=useState<"global"|"project">("project");
  const [current,setCurrent]=useState<Result|null>(null),[checked,setChecked]=useState<string[]>([]);
  const [selection,setSelection]=useState<Selected|null>(null);
  const [stopReason,setStopReason]=useState(""),[asSkill,setAsSkill]=useState(false);
  const [error,setError]=useState(""),[copied,setCopied]=useState(false);
  const [raw,setRaw]=useState<Definition|null>(null);
  const [followup,setFollowup]=useState<FollowupState|null>(null);
  const [colName,setColName]=useState(""),[colVis,setColVis]=useState<"private"|"team">("private"),[colTeam,setColTeam]=useState("");
  const [teamSlug,setTeamSlug]=useState(""),[teamName,setTeamName]=useState(""),[memberInputs,setMemberInputs]=useState<Record<string,string>>({});
  const [teamPkgTeam,setTeamPkgTeam]=useState(""),[teamPkgKey,setTeamPkgKey]=useState(""),[teamPkgTitle,setTeamPkgTitle]=useState(""),[teamPkgKind,setTeamPkgKind]=useState<Kind>("skill"),[teamPkgVersion,setTeamPkgVersion]=useState("1.0.0"),[teamPkgDesc,setTeamPkgDesc]=useState("");

  // v3 Catalog hook
  const v3Catalog = useV3Catalog("stable");
  const channel = v3Catalog.channel;
  const setChannel = useCallback((ch: Channel) => {
    v3Catalog.setChannel(ch);
  }, [v3Catalog]);

  async function loadFollowup(){
    try{setFollowup(await request<FollowupState>("/api/followup"))}
    catch{setFollowup(null)}
  }
  async function postFollowup(body:Record<string,unknown>){
    setError("");
    try{
      await request("/api/followup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      await loadFollowup();
    }catch(e){setError(String(e))}
  }
  async function reload(){
    setError("");
    try{
      const next=await request<Workspace>("/api/catalog");
      setWs(next);
      if(next.username)await loadFollowup(); else setFollowup(null);
    }catch(e){setError(String(e));setWs(null);setFollowup(null)}
  }
  async function start(){
    v3Catalog.refresh();
    await reload();
    await Promise.all([
      request<{translations:Dictionary;skills:Legacy[];meta:Manifest}>("/api/library").then(lib=>{setTranslations(lib.translations??{});setLegacy(lib.skills);setMeta(lib.meta)}).catch(e=>setError(String(e))),
      request<{items?:Manifest[]}>("/catalog.json").then(c=>setStaticItems(c.items??[])).catch(()=>{}),
    ]);
  }
  useEffect(()=>{
    const qp=new URLSearchParams(window.location.search);
    const sp=qp.get("repo")??qp.get("source");
    if(sp)setRepoQuery(sp);
    void start();
  },[]);

  // Merge v3 catalog items with existing sources (legacy, static, bundled, workspace)
  const v3Items = useMemo(() => v3Catalog.items.map(item => {
    const m = item.manifest;
    return {
      ...m,
      description: usable(m.description) ? m.description : m.id,
      permissions: accessSummary(m),
      ref: keyOf(m),
      manifest: m,
      url: item.published.url,
      date: item.published.publishedAt,
      publisher: item.published.publisher,
      files: Object.keys(m.hashes),
    } as Result;
  }), [v3Catalog.items]);

  const all=useMemo(()=>results(ws,channel,legacy,staticItems,meta, v3Items),[ws,channel,legacy,staticItems,meta, v3Items]);
  const cache=useMemo(()=>seed(Object.assign(Object.create(null),structuredClone(translations)),legacy),[translations,legacy]);
  const localized=useMemo(()=>new Map(all.map(m=>[m.description,descriptions(m.description,cache)])),[all,cache]);
  function localizedDescription(m:Result,language:Locale){
    const row=localized.get(m.description);
    return row?.[language]||row?.en||(usable(m.description)?m.description:m.id);
  }
  const admin=ws?.role==="admin";
  const active=all.filter(m=>m.kind===kind);
  const repoOptions=Array.from(new Set(active.flatMap(m=>[repoLabel(m.upstream),m.source]).filter(Boolean))).sort();
  const repoTerm=repoQuery.trim().toLowerCase();
  const terms=search.trim().toLowerCase().split(/\s+/);
  const entries=active.filter(m=>{
    if(picks.length>0)return picks.includes(m.id);
    if(repoTerm){
      const providerHay=[m.source,repoLabel(m.upstream),m.upstream??"",m.author].join(" ").toLowerCase();
      if(!providerHay.includes(repoTerm))return false;
    }
    const hayParts=[localizedDescription(m,locale),m.ref,m.description,m.descriptionKo??"",m.descriptionJa??"",m.descriptionZh??"",m.author,m.source,m.upstream??"",...m.targets];
    const hay=hayParts.join(" ").toLowerCase();
    if(aiKeywords.length>0&&!aiKeywords.some(kw=>hay.includes(kw.toLowerCase())))return false;
    return terms.every(t=>hay.includes(t));
  });
  const translatedCount=useMemo(()=>all.filter(m=>localized.get(m.description)?.[locale]).length,[all,localized,locale]);
  if(sort==="name")entries.sort((a,b)=>a.id.localeCompare(b.id));
  else if(sort==="date")entries.sort((a,b)=>b.date.localeCompare(a.date));
  else entries.sort((a,b)=>Number(!!b.manifest)-Number(!!a.manifest));
  const totalPages = v3Catalog.totalPages;
  const index = v3Catalog.currentPage - 1;
  const selected=active.filter(m=>checked.includes(m.ref));
  const chosen=selected.length?selected:current?[current]:[];
  const collection=kind==="profile"||kind==="bundle";
  const fallback=kind==="agent"&&compatibility(kind,target,scope).level==="unsupported"&&chosen.length>0&&
    chosen.every(m=>m.targets.includes(target)&&m.manifest?.agent&&!m.manifest.agent.restricted&&!m.manifest.agent.model&&!m.manifest.agent.skills.length&&!m.manifest.agent.extra.length&&!m.manifest.permissions.length);
  const supported=collection||fallback&&asSkill||chosen.every(m=>(m.targets.includes(target)||!!m.legacy)&&compatibility(kind,target,scope).level!=="unsupported");
  const release=ws?.feed.releases.find(m=>keyOf(m)===current?.ref&&m.channel===channel);
  const commands=(collection?chosen:chosen.slice(0,1)).map(m=>{
    const command=m.kind==="skill"?"":m.kind+" ";
    const verb=m.kind==="bundle"||m.kind==="profile"?"apply":"add";
    return "skillbrew "+command+verb+" "+(collection?m.ref:chosen.map(item=>item.ref).join(" "))+(verb==="add"?" --target "+target+" --"+scope:"")+(fallback&&asSkill?" --as-skill":"")+" --channel "+channel+" --dry-run --json";
  }).join("\n");
  function reset(){
    setAsSkill(false);setStopReason("");setCurrent(null);setRaw(null);setChecked([]);setCopied(false);
    v3Catalog.goToPage(1);
  }
  function navigate(next:string){
    setView(next);setSelection(null);reset();setSearch("");
  }
  async function edit(def:Definition,detail?:Detail){
    navigate("edit");setSelection({def,detail});
  }
  async function openDraft(key:string){
    try{const d=await request<Detail>("/api/catalog?key="+encodeURIComponent(key));edit(d.def,d)}
    catch(e){setError(String(e))}
  }
  async function getDefinition(m:Result){
    if(m.legacy)throw Error("Import the original files for a legacy entry");
    return Definition.parse(await request(m.url??"/api/catalog?starter="+encodeURIComponent(m.ref)));
  }
  async function show(m:Result){
    setStopReason("");setAsSkill(false);setCurrent(m);setRaw(null);setCopied(false);
    const hasDef=Boolean(m.url)||Boolean(ws?.bundled.some(b=>keyOf(b)===m.ref));
    if(m.manifest&&hasDef)try{
      const def=await getDefinition(m);
      setRaw(def);
    }catch(e){setError(String(e))}
  }
  async function stopPublic(){
    if(!release||!stopReason.trim())return;
    try{
      await api({action:"stopPublic",key:keyOf(release),digest:release.digest,reason:stopReason,channel,base:0});
      reset();await reload();
    }catch(e){setError(String(e))}
  }
  const tabs=adminMode?[
    ["queue",l("승인 대기함","Review Queue","審査待ち","待审批队列")],
    ["catalog",l("공용 패키지 관리","Public Packages","公開パッケージ","公共包管理")],
    ["drafts",l("신규 등록·초안","New & Drafts","新規・下書き","新建与草稿")],
    ["activity",l("감사 로그","Audit Log","監査ログ","审计日志")],
  ]:[
    ["catalog",l("패키지","Packages","パッケージ","软件包")],
    ["library",l("즐겨찾기·컬렉션","Favorites & Collections","お気に入り・コレクション","收藏与合集")],
    ["teams",l("팀 레지스트리","Team Registry","チームレジストリ","团队仓库")],
    ["drafts",l("등록 관리","Workspace","登録管理","注册管理")],
    ["tools",l("설치와 호환성","Installation","インストール","安装与兼容性")],
    ["activity",l("활동 기록","Activity","履歴","活动记录")],
  ];
  const kindLabel=(k:Kind)=>({
    skill:l("스킬","Skill","スキル","技能"),
    agent:l("에이전트","Agent","エージェント","智能体"),
    rule:l("규칙","Rule","ルール","规则"),
    command:l("명령","Command","コマンド","命令"),
    hook:"Hook",
    mcp:"MCP",
    bundle:l("번들","Bundle","バンドル","组合包"),
    profile:l("프로필","Profile","プロファイル","配置文件"),
  })[k];
  const drafts=ws?.drafts??[];
  const pendingDrafts=drafts.filter(d=>d.status==="submitted"||d.status==="conflict");
  const activeReleases=(ws?.feed.releases??[]).filter(r=>r.channel===channel);
  const stoppedReleases=(ws?.feed.withdrawn??[]).filter(w=>w.channel===channel);
  const disconnect=l("로컬 미연결","Device not connected","ローカル未接続","本地未连接");
  const statusBadge=(st:string)=>{
    const cls=st==="submitted"?"border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
      :st==="conflict"||st==="rejected"?"border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300"
      :st==="published"||st==="approved"?"border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
      :"border-zinc-300 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";
    return <span className={`mono inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${cls}`}>{st}</span>;
  };
  const headings=adminMode
    ?[l("승인 대기","Pending review","審査待ち","待审批"),l("작업 중인 초안","Drafts","下書き","草稿"),l(`활성 게시 (${channel})`,`Active (${channel})`,`公開中 (${channel})`,`已发布 (${channel})`),l(`중단됨 (${channel})`,`Withdrawn (${channel})`,`停止中 (${channel})`,`已停用 (${channel})`)]
    :[l("전체 패키지","Packages","全件","全部"),"Agents",l("승인 대기","Pending review","審査待ち","待审批"),l("설치 및 업데이트","Installs and updates","導入と更新","安装和更新")];
  const kpiValues=adminMode
    ?[pendingDrafts.length,drafts.length,activeReleases.length,stoppedReleases.length]
    :[all.length,all.filter(m=>m.kind==="agent").length,ws?.username?pendingDrafts.length:"—",disconnect];
  return <div className="space-y-5 pt-7">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="mono mb-1 text-sm font-medium text-blue-600 dark:text-blue-400">Skillbrew{adminMode?" · Admin":""}</p>
        <h1 className="text-3xl font-bold tracking-tight">{adminMode?l("관리자 페이지","Admin Console","管理ページ","管理后台"):initialKind==="agent"?l("전문 에이전트 카탈로그","Agent catalog","エージェント一覧","智能体目录"):l("패키지 카탈로그","Package catalog","パッケージ一覧","软件包目录")}</h1>
        {adminMode&&<p className={muted+" mt-1"}>{l("승인 대기 초안 검토, 공용 패키지 수정·게시, 배포 중단 및 감사 이력을 한곳에서 관리합니다.","Review pending submissions, edit & publish public packages, withdraw releases, and inspect audit logs.","審査待ちの確認、公開パッケージの編集・公開・停止、監査ログを一元管理します。","在此审核待审批草稿、编辑并发布公共包、停用版本以及查看审计日志。")}</p>}
      </div>
      <div className="flex gap-2">
        <select aria-label="Channel" className={input} value={channel} onChange={e=>{setChannel(e.target.value as Channel);reset()}}><option>stable</option><option>beta</option></select>
        {ws?.username?<button className={primary} onClick={()=>edit(emptyDefinition(ws,kind))}>{l("새 패키지","New package","新規作成","新建")}</button>:
          <Link className={button} href="/settings">{l("로그인","Sign in","ログイン","登录")}</Link>}
      </div>
    </div>
    {adminMode?<dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {kpiValues.map((v,i)=>
        <div key={i} className={panel}><dt className={muted}>{headings[i]}</dt><dd className={(typeof v==="number"?"mono mt-1.5 text-2xl font-bold":"mt-2 text-sm font-medium")+(i===0&&Number(v)>0?" text-amber-600 dark:text-amber-400":"")}>{typeof v==="number"&&v3Catalog.isLoading?"…":v}</dd></div>)}
    </dl>:<StatsBar items={[
      {key:"stats.skills",value:v3Catalog.isLoading?"…":all.length.toLocaleString()},
      {key:"stats.korean",value:v3Catalog.isLoading?"…":coverage(translatedCount,all.length)},
      {key:"stats.categories",value:String(kinds.length)},
      {key:"stats.sources",value:v3Catalog.isLoading?"…":String(new Set(all.map(m=>m.source)).size)},
      {key:"stats.targets",value:String(SUPPORTED_TARGETS.filter(tgt=>tgt!=="custom").length)},
      {key:"stats.price",value:t("stats.price.value")},
    ]}/>}
    {!adminMode&&<section className="rounded-xl border border-blue-200 bg-blue-50/80 p-4 dark:border-blue-900 dark:bg-blue-950/40">
      <div className="flex flex-col items-start justify-between gap-3 lg:flex-row lg:items-center">
        <div>
          <h2 className="text-xs font-bold text-blue-900 dark:text-blue-200">{l("🤖 AI 에이전트에서 Skillbrew 메타 스킬 사용하기","🤖 Use the Skillbrew meta skill in your AI agent","🤖 AIエージェントでメタスキルを使う","🤖 在 AI 智能体中使用 Skillbrew 元技能")}</h2>
          <p className="mt-1 text-xs text-blue-800 dark:text-blue-300">{l("메타 스킬을 등록하면 자연어 요청만으로 스킬·에이전트·규칙·명령·MCP를 검색하고 안전하게 설치할 수 있습니다.","Register the meta skill to search and safely install skills, agents, rules, commands, and MCPs via natural language.","メタスキルを登録すると、自然な依頼だけで検索・安全なインストールまで自動案内します。","注册元技能后，仅需自然语言即可搜索并安全安装各类包。")}</p>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2 lg:shrink-0">
          <div className="flex max-w-full flex-wrap items-center gap-2 rounded-md bg-zinc-950 px-2.5 py-1.5 dark:bg-black">
            <code className="mono whitespace-pre-wrap break-all text-[11px] leading-5 text-emerald-400">{installCli + "\n" + registerMetaSkill}</code>
            <button type="button" onClick={()=>{navigator.clipboard.writeText(installCli+"\n"+registerMetaSkill).then(()=>{setInitCopied(true);setTimeout(()=>setInitCopied(false),1500)}).catch(()=>{})}} className="mono rounded bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700">{initCopied?"✓":l("복사","Copy","コピー","复制")}</button>
          </div>
          <Link href="/guide" className={primary}>{l("설치 가이드 →","Guide →","ガイド →","指南 →")}</Link>
        </div>
      </div>
    </section>}
    <nav className="flex flex-wrap items-center gap-1.5 border-b border-zinc-200 pb-2.5 dark:border-zinc-800">
      {tabs.map(([k,name])=><button key={k} className={view===k||view==="edit"&&k==="drafts"?primary:button}
        aria-pressed={view===k} onClick={()=>navigate(k)}>{name}{k==="queue"&&pendingDrafts.length>0?` (${pendingDrafts.length})`:""}</button>)}
      <Link href="/settings" className="ml-auto px-2 text-xs text-zinc-500 hover:underline dark:text-zinc-400">{ws?.role==="admin"?"Admin · ":""}{l("설정","Settings","設定","设置")}</Link>
    </nav>
    {error&&<div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700 dark:text-red-300">
      {error}<button className={button} onClick={start}>{l("다시 시도","Retry","再試行","重试")}</button>
    </div>}
    {adminMode&&!v3Catalog.isLoading&&!ws?.username&&<div className={panel+" space-y-3"}>
      <p className="text-sm">{l("관리자 기능을 사용하려면 먼저 관리자 계정으로 로그인하세요.","Sign in with an administrator account to access the Admin Console.","管理者アカウントでログインしてください。","请使用管理员账号登录。")}</p>
      <Link href="/settings" className={primary+" inline-block"}>{l("로그인하러 가기","Sign in","ログイン","前往登录")}</Link>
    </div>}
    {adminMode&&!v3Catalog.isLoading&&ws?.username&&ws.role!=="admin"&&<div className={panel+" space-y-3"}>
      <p className="text-sm text-red-700 dark:text-red-300">{l("관리자 권한이 필요합니다.","Administrator access required.","管理者権限が必要です。","需要管理员权限。")}</p>
      <Link href="/catalog" className={button+" inline-block"}>{l("카탈로그로 돌아가기","Back to catalog","カタログへ戻る","返回目录")}</Link>
    </div>}
    {(!adminMode||ws?.role==="admin")&&<>
    {view==="catalog"&&<>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {kinds.map(k=><button key={k} aria-pressed={k===kind} className={"border-b-2 py-1 text-sm font-semibold "+(kind===k?"border-blue-600 text-blue-600 dark:text-blue-400":"border-transparent text-zinc-500")}
          onClick={()=>{setKind(k);setRepoQuery("");reset();setSearch("");setPicks([])}}>{names[k]} <span className="mono text-xs">{all.filter(p=>p.kind===k).length}</span></button>)}
      </div>
      {!adminMode&&<HelpAssistant
        onKeywords={kws=>{setAiKeywords(kws);setPicks([]);v3Catalog.goToPage(1)}}
        onPick={ids=>{setPicks(ids);v3Catalog.goToPage(1)}}
        getCandidates={()=>aiKeywords.length?entries.slice(0,30).map(m=>({id:m.id,description:localizedDescription(m,locale).slice(0,140)})):[]}
      />}
      {picks.length>0&&<div className="flex flex-wrap items-center gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs dark:border-emerald-900 dark:bg-emerald-950/40">
        <span className="text-emerald-800 dark:text-emerald-300">🤝 {l("도우미 추천","Assistant picks","アシスタントの推奨","助手推荐")} <b className="mono">{picks.length}</b>{l("개만 표시 중"," shown","件のみ表示"," 个")}</span>
        <button type="button" onClick={()=>{setPicks([]);v3Catalog.goToPage(1)}} className="rounded border border-emerald-400 px-2 py-0.5 text-[11px] text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950">{l("전체 결과 보기","Show all results","すべて表示","显示全部")}</button>
      </div>}
      <div className="flex flex-wrap gap-2">
        <input type="search" aria-label="Search" className={input+" flex-1 basis-48"} value={search} onChange={e=>{setSearch(e.target.value);v3Catalog.goToPage(1)}} placeholder={l("이름, 설명, 출처, 호스트로 검색","Search packages, authors and hosts","名前やツールで検索","搜索名称、来源、工具")}/>
        <div className="relative flex basis-56 items-center">
          <input
            type="text"
            list="catalog-repo-list"
            aria-label="Filter by repository or provider"
            className={input+" w-full pr-7"}
            value={repoQuery}
            onChange={e=>{setRepoQuery(e.target.value);v3Catalog.goToPage(1)}}
            placeholder={l("레포·공급자 필터 (예: ECC, VoltAgent)","Filter by repo/provider (e.g. ECC, VoltAgent)","リポジトリ絞り込み (ECC, VoltAgent)","按仓库/来源筛选 (如 ECC, VoltAgent)")}
          />
          {repoQuery&&<button type="button" aria-label="Clear repository filter" onClick={()=>{setRepoQuery("");v3Catalog.goToPage(1)}} className="absolute right-2 text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">✕</button>}
          <datalist id="catalog-repo-list">
            {repoOptions.map(opt=><option key={opt} value={opt}/>)}
          </datalist>
        </div>
        <select className={input} aria-label="Sort" value={sort} onChange={e=>{setSort(e.target.value);v3Catalog.goToPage(1)}}>
          <option value="source">{l("등록 패키지 우선","Managed first","登録順","已注册优先")}</option>
          <option value="name">{l("이름순","Name","名前順","名称")}</option>
          <option value="date">{l("최근 변경순","Recently updated","更新順","最近更新")}</option>
        </select>
      </div>
      {chosen.length>0&&<section className={panel+" space-y-3"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="mono break-all font-bold">{current?.ref??selected.length+" "+names[kind]}</h2>
          <button className={button} onClick={reset}>{l("선택 해제","Clear","解除","清除")}</button>
        </div>
        {current&&<>
          <p className="break-words text-sm leading-6">{localizedDescription(current,locale)}</p>
          <p className={muted}>{current.author} · {current.source} · {current.publisher??"—"} · {channel} · v{current.version} · {current.date.slice(0,10)} · {disconnect}</p>
          {current.upstream?.startsWith("https://")?<div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={badge}>{repoLabel(current.upstream)||current.source} / {kindLabel(current.kind)}</span>
            <a className="break-all text-blue-600 underline dark:text-blue-400" rel="noreferrer" target="_blank" href={current.upstream}>{current.upstream} ↗</a>
          </div>:<span className={badge}>{current.source} / {kindLabel(current.kind)}</span>}
          <p className={muted}>{current.targets.join(", ")} · {current.permissions.join(", ")||l("권한은 설치 계획에서 확인","Check permissions in preview","権限は計画で確認","预览中确认权限")}</p>
          <details><summary className="cursor-pointer text-sm">{l("파일과 버전 정보","Files and release","ファイルとバージョン","文件和版本")}</summary>
            <pre className={code}>{JSON.stringify(current.manifest??current.legacy,null,2)}</pre>
          </details>
          {raw&&keyOf(raw)===current.ref&&<div className="space-y-2">
            {Object.entries(raw.files).map(([name,content])=><details key={name}>
              <summary className="mono cursor-pointer break-words text-xs">{name}</summary><pre className={code}>{content}</pre></details>)}
            <div className="flex flex-wrap gap-2">
              <button className={button} onClick={()=>saveFile(raw.id+".json",raw)}>{l("내보내기","Export","書き出し","导出")}</button>
              {ws?.personal&&<button className={button} onClick={()=>edit(withPackageId({...raw,source:ws.personal!,version:"1.0.0"},raw.id.slice(0,104).replace(/-$/,"")+"-copy"))}>{l("개인 복제","Clone privately","個人用に複製","个人副本")}</button>}
              {admin&&(!release||drafts.some(d=>d.key===current.ref))&&<button className={button} onClick={()=>drafts.some(d=>d.key===current.ref)?openDraft(current.ref):edit({...raw,version:raw.version.split(".").map((n,i)=>i===2?String(Number(n)+1):n).join(".")})}>{l("관리자 편집","Edit as admin","管理者編集","管理员编辑")}</button>}
            </div>
            {admin&&release&&!drafts.some(d=>d.key===current.ref)&&<details>
              <summary>{l("공개본 배포 중단","Withdraw public release","公開版を停止","停止公开发布")}</summary>
              <p className={muted}>{release.channel} · {release.version} · {release.publisher}</p>
              <label>{l("중단 사유","Reason","理由","原因")}<input className={input} value={stopReason} onChange={e=>setStopReason(e.target.value)}/></label>
              <button className={button} disabled={!stopReason.trim()} onClick={stopPublic}>{l("이 버전 배포 중단","Withdraw this version","配布停止","停止此版本")}</button>
            </details>}
          </div>}
        </>}
        <div className="flex flex-wrap items-center gap-2">
          {!collection&&<><select className={input} aria-label="Host" value={target} onChange={e=>{setTarget(e.target.value as Target);setCopied(false)}}>
            {SUPPORTED_TARGETS.filter(t=>t!=="custom").map(t=><option key={t}>{t}</option>)}
          </select>
          <select className={input} aria-label="Scope" value={scope} onChange={e=>{setScope(e.target.value as typeof scope);setCopied(false)}}>
            <option>project</option><option>global</option>
          </select>
          {fallback&&<label className={muted}><input type="checkbox" checked={asSkill} onChange={e=>{setAsSkill(e.target.checked);setCopied(false)}}/> {l("지침만 설치. 독립 에이전트 호출 불가","Instructions only. No independent agent.","指示のみ。独立実行不可","仅安装指令，无法独立调用")}</label>}
          <span className={muted}>{supported?(fallback?"partial":compatibility(kind,target,scope).level):l("지원 대상 확인 필요","Check compatibility","互換性を確認","请确认兼容性")}</span></>}
          <button className={button} disabled={!supported} onClick={()=>navigator.clipboard.writeText(commands).then(()=>setCopied(true)).catch(()=>setError("Clipboard unavailable"))}>
            {copied?l("복사됨","Copied","コピー済み","已复制"):l("미리보기 명령 복사","Copy preview commands","プレビューコマンドをコピー","复制预览命令")}</button>
        </div>
        {supported&&<pre className={code}>{commands}</pre>}
      </section>}
      <p className={muted} role="status">{v3Catalog.isLoading?l("불러오는 중","Loading","読み込み中","加载中"):entries.length?entries.length+" · "+(v3Catalog.currentPage)+" / "+totalPages:l("검색 결과가 없습니다.","No matches.","該当なし","没有结果")}
        {v3Catalog.error && <span className="ml-2 text-amber-600 dark:text-amber-400">({v3Catalog.error})</span>}
        {v3Catalog.isLoadingMore && <span className="ml-2 text-blue-600 dark:text-blue-400">({l("더 로드 중...","Loading more...","読み込み中...","加载更多...")})</span>}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {entries.slice(index*pageSize,index*pageSize+pageSize).map(m=><article key={m.ref} className={panel+" transition hover:border-blue-300 dark:hover:border-blue-800"}>
          <div className="flex items-start gap-2.5">
            <input type="checkbox" aria-label={m.ref} className="mt-1" checked={checked.includes(m.ref)} onChange={e=>{
              setCopied(false);setChecked(e.target.checked?[...checked,m.ref]:checked.filter(k=>k!==m.ref));
            }}/>
            <button className="mono flex-1 break-all text-left text-sm font-bold text-blue-700 hover:underline dark:text-blue-300" onClick={()=>{setChecked([]);void show(m);window.scrollTo(0,180)}}>{m.id}</button>
            {ws?.username&&<button aria-label={"Favorite "+m.ref} className="text-sm text-amber-500 transition hover:scale-110" onClick={()=>void postFollowup({action:"toggleFavorite",packageKey:m.ref})}>{followup?.favorites.includes(m.ref)?"★":"☆"}</button>}
            <span className={badge}>v{m.version}</span>
          </div>
          <p className="my-2.5 line-clamp-3 break-words text-sm leading-6 text-zinc-700 dark:text-zinc-300">{localizedDescription(m,locale)}</p>
          {m.permissions.length>0&&<p className="mb-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">{m.permissions.join(", ")}</p>}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {m.upstream?.startsWith("https://")?<a href={m.upstream} target="_blank" rel="noreferrer" className="mono rounded-md border border-blue-200/80 bg-blue-50/70 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 hover:underline dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300" onClick={e=>e.stopPropagation()}>
              {repoLabel(m.upstream)||m.source} / {kindLabel(m.kind)} ↗
            </a>:<span className={badge}>{m.source} / {kindLabel(m.kind)}</span>}
            <span className={muted}>{m.author} · {m.targets.slice(0,4).join(", ")}{m.targets.length>4?` +${m.targets.length-4}`:""}</span>
          </div>
        </article>)}
      </div>
      <div className="flex items-center justify-center gap-3">
        <button className={button} disabled={v3Catalog.currentPage===1||v3Catalog.isLoading} onClick={()=>v3Catalog.goToPage(v3Catalog.currentPage-1)}>{l("이전","Previous","前へ","上一页")}</button>
        <span className="mono text-sm">{v3Catalog.currentPage} / {totalPages}</span>
        <button className={button} disabled={v3Catalog.currentPage>=totalPages||v3Catalog.isLoading||v3Catalog.isLoadingMore} onClick={()=>v3Catalog.goToPage(v3Catalog.currentPage+1)}>{l("다음","Next","次へ","下一页")}</button>
        <button className={button} disabled={!v3Catalog.hasMore||v3Catalog.isLoadingMore} onClick={v3Catalog.loadMore}>{l("더 보기","Load more","もっと見る","加载更多")}</button>
      </div>
    </>}
    {view==="edit"&&selection&&ws&&<Editor key={keyOf(selection.def)} selection={selection} workspace={ws} exit={()=>navigate(adminMode?"queue":"drafts")} refresh={reload} channel={channel}/>}
    {view==="queue"&&admin&&<div className="space-y-3">
      <p className={muted}>{l("일반 사용자가 공용 등록을 요청했거나 원본 동기화 충돌이 발생한 항목입니다. 클릭해 검토·승인·반려 또는 게시할 수 있습니다.","Pending user submissions and upstream sync conflicts. Click an item to review, approve, reject, or publish.","公開申請または同期競合中の項目です。クリックして審査・公開できます。","待审批的公共包提交或同步冲突项。点击即可审核、批准、拒绝或发布。")}</p>
      {pendingDrafts.length===0?<div className={panel+" py-8 text-center"}>
        <p className="text-sm font-medium">{l("현재 승인 대기 중인 항목이 없습니다.","No pending items in the review queue.","承認待ちの項目はありません。","当前没有待审批项。")}</p>
        <p className={muted+" mt-1"}>{l("신규 등록·초안 탭에서 직접 패키지를 작성하거나 공용 패키지 관리 탭에서 기존 패키지를 수정할 수 있습니다.","Create new packages in New & Drafts or edit existing releases in Public Packages.","新規・下書きタブで作成するか、公開パッケージタブで既存版を編集できます。","可在“新建与草稿”中创建，或在“公共包管理”中编辑已发布版本。")}</p>
      </div>:pendingDrafts.map(d=><div key={d.key} className={panel+" flex flex-wrap items-center justify-between gap-3"}>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono break-all text-sm font-semibold">{d.key}</span>
            {statusBadge(d.status)}
            <span className={badge}>r{d.rev}</span>
          </div>
          <p className={muted}>{d.owner} · {d.updated_at.slice(0,10)} · {d.reason}</p>
        </div>
        <button className={primary} onClick={()=>openDraft(d.key)}>{l("검토·편집","Review & Edit","審査・編集","审核与编辑")}</button>
      </div>)}
    </div>}
    {view==="drafts"&&ws?.username&&<div className="space-y-4">
      <div className={panel+" flex flex-wrap items-center justify-between gap-3"}>
        <div>
          <h2 className="text-sm font-semibold">{l("빠른 초안 작성","Quick create draft","新規下書き作成","快速新建草稿")}</h2>
          <p className={muted}>{l("공용 카탈로그에 게시하기 전 초안을 작성하거나 파일·ZIP·GitHub에서 불러오는 작업 공간입니다.","Workspace for authoring or importing drafts before publishing to the public catalog.","公開前に下書きの作成やインポートを行う作業スペースです。","在发布到公共目录前编写或导入草稿的工作区。")}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(["skill","agent","rule","command","hook","mcp"] as const).map(k=><button key={k} className={button} onClick={()=>edit(emptyDefinition(ws,k))}>+ {names[k]}</button>)}
        </div>
      </div>
      <Importer admin={admin} defaultOpen={adminMode} refresh={reload} open={def=>edit(def)}/>
      <p className={muted}>{l("내 초안과 검토 요청","My drafts and review requests","下書きと審査依頼","我的草稿和审查请求")} · {drafts.length}</p>
      {drafts.map(d=><button key={d.key} className={panel+" flex w-full flex-wrap items-center justify-between gap-2 text-left transition hover:border-blue-500"} onClick={()=>openDraft(d.key)}>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono break-all text-sm font-semibold">{d.key}</span>
            {statusBadge(d.status)}
            <span className={badge}>r{d.rev}</span>
          </div>
          <p className={muted}>{d.owner} · {d.updated_at.slice(0,10)} · {d.reason}</p>
        </div>
        <span className="text-xs font-medium text-blue-600 dark:text-blue-400">{l("열기 →","Open →","開く →","打开 →")}</span>
      </button>)}
    </div>}
    {view==="tools"&&<div className={panel+" space-y-3"}>
      <h2 className="font-semibold">{disconnect}</h2>
      <p className={muted}>{l("설치 버전과 프로젝트별 상태는 로컬 UI에서 확인하세요. 공개 웹은 기기 파일에 접근하지 않습니다.","Use the local UI for installed versions and project status. This site has no local access.","導入済みの版と状態はローカル UI で確認できます。","请在本地 UI 查看已安装版本和状态。")}</p>
      <pre className={code}>{"skillbrew ui\\nskillbrew source list\\nskillbrew profile list\\nskillbrew compatibility\\nskillbrew history".replaceAll("\\n","\n")}</pre>
      <div className="grid gap-2 md:grid-cols-2">{SUPPORTED_TARGETS.map(t=><div className="break-all" key={t}>
        <span className="mono text-sm">{t}</span>
        <p className={muted}>{(["project","global"] as const).map(s=>s+" · "+compatibility(kind,t,s).level+" "+compatibility(kind,t,s).base).join(" / ")}</p>
      </div>)}</div>
    </div>}
    {view==="library"&&ws?.username&&<div className="space-y-4">
      <p className={muted}>{l("자주 쓰는 패키지를 즐겨찾기(★)하거나 개인·팀 컬렉션으로 묶어 관리합니다.","Star packages (★) or organize them into private and team collections.","よく使うパッケージをお気に入り(★)やコレクションにまとめます。","收藏常用包（★）或整理到私有/团队合集中。")}</p>
      <section className={panel+" space-y-2"}>
        <h2 className="font-semibold">{l("즐겨찾기","Favorites","お気に入り","收藏")} · {followup?.favorites.length??0}</h2>
        {!followup?.favorites.length?<p className={muted}>{l("패키지 목록에서 ☆를 눌러 즐겨찾기에 추가하세요.","Click ☆ on any package to favorite it.","一覧で ☆ を押すと追加されます。","在列表中点击 ☆ 即可收藏。")}</p>:
          <div className="flex flex-wrap gap-2">{followup.favorites.map(k=><span key={k} className="mono inline-flex items-center gap-2 rounded border border-zinc-300 px-2 py-1 text-xs dark:border-zinc-700">
            {k}<button aria-label={"Unfavorite "+k} onClick={()=>void postFollowup({action:"toggleFavorite",packageKey:k})}>×</button>
          </span>)}</div>}
      </section>
      <section className={panel+" space-y-3"}>
        <h2 className="font-semibold">{l("컬렉션","Collections","コレクション","合集")} · {followup?.collections.length??0}</h2>
        <div className="flex flex-wrap gap-2">
          <input className={input} placeholder={l("새 컬렉션 이름","Collection name","コレクション名","合集名称")} value={colName} onChange={e=>setColName(e.target.value)}/>
          <select className={input} value={colVis} onChange={e=>setColVis(e.target.value as "private"|"team")}>
            <option value="private">{l("개인","Private","個人","私有")}</option>
            <option value="team">{l("팀 공유","Team","チーム","团队")}</option>
          </select>
          {colVis==="team"&&<select className={input} value={colTeam} onChange={e=>setColTeam(e.target.value)}>
            <option value="">{l("팀 선택","Select team","チーム選択","选择团队")}</option>
            {(followup?.teams??[]).map(t=><option key={t.slug} value={t.slug}>{t.name} ({t.slug})</option>)}
          </select>}
          <button className={primary} disabled={!colName.trim()||(colVis==="team"&&!colTeam)} onClick={async()=>{await postFollowup({action:"createCollection",name:colName,visibility:colVis,teamSlug:colVis==="team"?colTeam:undefined});setColName("")}}>{l("생성","Create","作成","创建")}</button>
        </div>
        {(followup?.collections??[]).map(c=><div key={c.id} className={panel+" space-y-2"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">{c.name} <span className={muted}>({c.visibility}{c.teamSlug?" · "+c.teamSlug:""})</span></span>
            {c.owner===ws.username&&<button className={button} onClick={()=>void postFollowup({action:"deleteCollection",id:c.id})}>{l("삭제","Delete","削除","删除")}</button>}
          </div>
          {current&&<button className={button} onClick={()=>void postFollowup({action:"setCollectionItem",collectionId:c.id,packageKey:current.ref,include:!c.items.includes(current.ref)})}>
            {c.items.includes(current.ref)?l("선택 패키지 제거: ","Remove ","除外: ","移除 ")+current.ref:l("선택 패키지 추가: ","Add ","追加: ","添加 ")+current.ref}
          </button>}
          <div className="flex flex-wrap gap-2">{c.items.map(k=><span key={k} className="mono inline-flex items-center gap-2 rounded border border-zinc-300 px-2 py-1 text-xs dark:border-zinc-700">
            {k}<button onClick={()=>void postFollowup({action:"setCollectionItem",collectionId:c.id,packageKey:k,include:false})}>×</button>
          </span>)}</div>
        </div>)}
      </section>
    </div>}
    {view==="teams"&&ws?.username&&<div className="space-y-4">
      <p className={muted}>{l("초대한 팀원에게만 보이는 비공개 패키지 저장소입니다. 사내·프로젝트 전용 스킬과 에이전트를 외부 공개 없이 공유하세요.","Private registry visible only to invited team members. Share internal skills and agents without publishing publicly.","招待したメンバーのみ閲覧できる非公開レジストリです。社内・プロジェクト専用のスキルを安全に共有できます。","仅对受邀团队成员可见的私有仓库，可安全共享内部技能与智能体而无需公开发布。")}</p>
      <section className={panel+" space-y-2"}>
        <h2 className="font-semibold">{l("팀 생성","Create team","チーム作成","创建团队")}</h2>
        <div className="flex flex-wrap gap-2">
          <input className={input} placeholder="team-slug" value={teamSlug} onChange={e=>setTeamSlug(e.target.value)}/>
          <input className={input} placeholder={l("팀 이름","Team name","チーム名","团队名称")} value={teamName} onChange={e=>setTeamName(e.target.value)}/>
          <button className={primary} disabled={!teamSlug.trim()||!teamName.trim()} onClick={async()=>{await postFollowup({action:"createTeam",slug:teamSlug,name:teamName});setTeamSlug("");setTeamName("")}}>{l("팀 만들기","Create","作成","创建")}</button>
        </div>
      </section>
      {(followup?.teams??[]).map(t=><section key={t.slug} className={panel+" space-y-3"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">{t.name} <span className="mono text-xs text-zinc-500">({t.slug}) · {t.role}</span></h3>
        </div>
        <p className={muted}>{l("멤버","Members","メンバー","成员")}: {t.members.map(m=>`${m.username}(${m.role})`).join(", ")}</p>
        {t.role==="owner"&&<div className="flex flex-wrap gap-2">
          <input className={input} placeholder={l("추가할 사용자 아이디","Username to add","ユーザー名","用户名")} value={memberInputs[t.slug]??""} onChange={e=>setMemberInputs({...memberInputs,[t.slug]:e.target.value})}/>
          <button className={button} disabled={!(memberInputs[t.slug]??"").trim()} onClick={async()=>{await postFollowup({action:"addTeamMember",teamSlug:t.slug,memberUsername:memberInputs[t.slug]});setMemberInputs({...memberInputs,[t.slug]:""})}}>{l("멤버 추가","Add member","追加","添加成员")}</button>
        </div>}
        <div className="space-y-1">
          <p className={muted}>{l("팀 비공개 패키지","Team private packages","非公開パッケージ","团队私有包")} · {t.packages.length}</p>
          {t.packages.map(p=><div key={p.packageKey} className="flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-800">
            <span className="mono">{p.packageKey} · {p.kind} · v{p.version} ({p.title})</span>
            <button className={button} onClick={()=>void postFollowup({action:"removeTeamPackage",teamSlug:t.slug,packageKey:p.packageKey})}>{l("제거","Remove","削除","移除")}</button>
          </div>)}
        </div>
      </section>)}
      {(followup?.teams.length??0)>0&&<section className={panel+" space-y-2"}>
        <h2 className="font-semibold">{l("팀 비공개 패키지 등록","Publish private package to team","チームパッケージ登録","发布团队私有包")}</h2>
        <div className="flex flex-wrap gap-2">
          <select className={input} value={teamPkgTeam} onChange={e=>setTeamPkgTeam(e.target.value)}>
            <option value="">{l("팀 선택","Select team","チーム選択","选择团队")}</option>
            {(followup?.teams??[]).map(t=><option key={t.slug} value={t.slug}>{t.name}</option>)}
          </select>
          <select className={input} value={teamPkgKind} onChange={e=>setTeamPkgKind(e.target.value as Kind)}>
            {kinds.map(k=><option key={k}>{k}</option>)}
          </select>
          <input className={input} placeholder="package-key" value={teamPkgKey} onChange={e=>setTeamPkgKey(e.target.value)}/>
          <input className={input} placeholder={l("제목","Title","タイトル","标题")} value={teamPkgTitle} onChange={e=>setTeamPkgTitle(e.target.value)}/>
          <input className={input} placeholder="1.0.0" value={teamPkgVersion} onChange={e=>setTeamPkgVersion(e.target.value)}/>
          <input className={input} placeholder={l("설명","Description","説明","说明")} value={teamPkgDesc} onChange={e=>setTeamPkgDesc(e.target.value)}/>
          <button className={primary} disabled={!teamPkgTeam||!teamPkgKey.trim()||!teamPkgTitle.trim()} onClick={async()=>{await postFollowup({action:"publishTeamPackage",teamSlug:teamPkgTeam,packageKey:teamPkgKey,title:teamPkgTitle,kind:teamPkgKind,version:teamPkgVersion,description:teamPkgDesc});setTeamPkgKey("");setTeamPkgTitle("");setTeamPkgDesc("")}}>{l("팀에 게시","Publish","公開","发布")}</button>
        </div>
      </section>}
    </div>}
    {view==="activity"&&ws?.username&&<div className={panel+" space-y-2"}>
      <h2 className="font-semibold">{adminMode?l("감사 로그","Audit Log","監査ログ","审计日志"):l("최근 활동","Recent activity","最近の操作","最近活动")} · {ws.events.length}</h2>
      {ws.events.length===0?<p className={muted}>{l("기록된 활동이 없습니다.","No recorded activity yet.","記録された操作はありません。","暂无活动记录。")}</p>:
        <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {ws.events.map((e,i)=><div className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs" key={i}>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {statusBadge(e.action)}
              <span className="mono break-all font-medium">{e.key}</span>
              <span className={muted}>{e.actor} · r{e.rev} · {e.reason}</span>
            </div>
            <span className="mono text-[10px] text-zinc-400">{e.event_time.slice(0,19).replace("T"," ")}</span>
          </div>)}
        </div>}
    </div>}
    {["library","teams","drafts","activity"].includes(view)&&!ws?.username&&<Link href="/settings" className="text-blue-600 underline">{l("로그인 후 이용하세요.","Sign in to continue.","ログインしてください。","请先登录。")}</Link>}
    {!adminMode&&<p className="mt-8 border-t border-zinc-200 pt-5 text-center text-[11px] leading-relaxed text-zinc-400 dark:border-zinc-800">{l("⚠️ 이 카탈로그의 항목은 커뮤니티 및 서드파티 작성자가 제공하며, 실행형 Hook·MCP·권한 확대 항목은 명시적 신뢰 승인(--trust) 없이는 자동 설치·실행되지 않습니다. 설치 전 원본 저장소와 권한을 확인하세요.","⚠️ Catalog entries come from community and third-party repositories. Executable Hooks, MCPs, and permission expansions are never installed or executed without explicit --trust approval. Review source repos before installing.","⚠️ コミュニティおよびサードパーティ製です。実行コードやMCPは明示的な --trust 承認なしには導入・実行されません。","⚠️ 目录内容来自社区和第三方仓库，Hook/MCP 需经 --trust 明确批准后才会安装。")}</p>}
    </>}
  </div>;
}