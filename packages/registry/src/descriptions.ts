export type Language = "en" | "ko" | "ja" | "zh";
export type Translations = Partial<Record<Language,string>>;
export type Dictionary = Record<string,Translations>;

export function usable(text:string) {
  return /[\p{L}\p{N}]/u.test(text) && !/^name\s*:/i.test(text.trim());
}

export function sourceLanguage(text:string):Language {
  if (/^Remote MCP server:/.test(text)) return "en";
  const count=(pattern:RegExp)=>text.match(pattern)?.length??0;
  const latin=count(/[a-z]/gi);
  if (count(/[가-힣]/g)*4>latin) return "ko";
  if (count(/[ぁ-ヿ]/g)*6>latin) return "ja";
  if (count(/[一-龥]/g)*3>latin) return "zh";
  return "en";
}

export function descriptions(text:string, cache:Dictionary):Translations {
  if (!usable(text)) return {};
  const hook=/^([\w.-]+ [\w.-]+) hook( \(.+\))?$/.exec(text);
  if(hook){
    const [,name,path=""]=hook;
    return {en:text,ko:name+" 훅"+path,ja:name+" フック"+path,zh:name+" 钩子"+path};
  }
  const match=/^(Remote )?MCP server: (.+)$/.exec(text);
  if(match){
    const [,remote,name]=match;
    return {en:text,ko:(remote?"원격 ":"")+"MCP 서버: "+name,
      ja:(remote?"リモート":"")+"MCP サーバー: "+name,zh:(remote?"远程 ":"")+"MCP 服务器: "+name};
  }
  return {...(Object.hasOwn(cache,text)?cache[text]:{}),[sourceLanguage(text)]:text};
}

export function seed(cache:Dictionary,skills: Array<{description:string;descriptionKo?:string;descriptionJa?:string;descriptionZh?:string}>) {
  for(const s of skills){
    const key=s.description;
    const row=cache[key]??={};
    if(s.descriptionKo?.trim()) row.ko=s.descriptionKo;
    if(s.descriptionJa?.trim()) row.ja=s.descriptionJa;
    if(s.descriptionZh?.trim()) row.zh=s.descriptionZh;
  }
  return cache;
}

export function coverage(count:number,total:number){
  if(!total) return "0%";
  if(count===total) return "100%";
  return Math.min(99.99,100*count/total).toFixed(2)+"%";
}
