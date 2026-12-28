import { readdirSync } from "node:fs";
import { keyOf, type Kind } from "@skillbrew/registry/v2";
import { read, type Context } from "../engine/transaction.js";
import { installRoute } from "../engine/catalog.js";
import { createResolver } from "../engine/resolver.js";
import { list } from "./list.js";
import { ranker } from "./ranking.js";
import { asSkill } from "./search.js";

export interface RecommendOptions {
  project?: boolean;
  global?: boolean;
}

export interface Recommendation {
  kind: Kind;
  ref: string;
  installRef: string;
  installRoute: ReturnType<typeof installRoute> | "legacy";
  version: string;
  targets: string[];
  reasons: string[];
  installed: boolean;
  installedVersion?: string;
}

const IGNORE_DEP_TOKENS = new Set([
  "types", "eslint", "prettier", "babel", "rollup", "webpack", "esbuild", "tsup",
  "core", "utils", "common", "shared", "client", "server", "cli", "sdk", "api",
  "lib", "plugin", "config", "preset", "loader", "adapter", "runtime", "node",
  "dom", "web", "app", "test", "testing", "dev", "build", "lint", "format",
]);

function normalizeStackToken(raw: string): string | undefined {
  let token = raw.trim().toLowerCase();
  if (!token) return undefined;
  if (token.startsWith("@")) {
    const [scope, name] = token.slice(1).split("/");
    token = name && !IGNORE_DEP_TOKENS.has(name) && name.length >= 3 ? name : scope ?? "";
  }
  token = token.replace(/-(js|ts|sdk|core|client|server|cli|orm|api|react|node|plugin)$/i, "");
  if (token.length < 3 || token.length > 24) return undefined;
  if (!/^[a-z][a-z0-9-]*$/.test(token)) return undefined;
  if (IGNORE_DEP_TOKENS.has(token)) return undefined;
  if (token === "tailwindcss") return "tailwind";
  if (token === "ioredis") return "redis";
  if (token === "mongoose") return "mongodb";
  if (token === "anthropic-ai") return "anthropic";
  return token;
}

function extractDynamicStackTokens(scanDir: string, files: string[]): Map<string, string> {
  const tokens = new Map<string, string>();
  const add = (raw: string, source: string) => {
    const tok = normalizeStackToken(raw);
    if (tok && !tokens.has(tok)) tokens.set(tok, `${tok} (${source})`);
  };

  if (files.includes("package.json")) {
    const pkgText = read(scanDir, "package.json", 512 * 1024)?.toString() ?? "";
    try {
      const pkg = JSON.parse(pkgText);
      for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
        const values = pkg?.[section];
        if (!values || typeof values !== "object") continue;
        for (const key of Object.keys(values)) add(key, "package.json");
      }
    } catch {
      // Ignore malformed package.json here; filesystem signals still work.
    }
  }

  for (const name of ["requirements.txt", "pyproject.toml"]) {
    if (!files.includes(name)) continue;
    const text = read(scanDir, name, 512 * 1024)?.toString() ?? "";
    for (const m of text.matchAll(/^[ \t]*["']?([a-zA-Z0-9][a-zA-Z0-9_-]{2,24})["']?[ \t]*(?:[=<>!~\[]|$)/gm)) {
      add(m[1], name);
    }
  }

  if (files.includes("go.mod")) {
    const text = read(scanDir, "go.mod", 512 * 1024)?.toString() ?? "";
    for (const m of text.matchAll(/github\.com\/[a-zA-Z0-9_-]+\/([a-zA-Z0-9_-]+)/g)) {
      add(m[1], "go.mod");
    }
  }

  if (files.includes("Cargo.toml")) {
    const text = read(scanDir, "Cargo.toml", 512 * 1024)?.toString() ?? "";
    for (const m of text.matchAll(/^([a-zA-Z][a-zA-Z0-9_-]{2,24})\s*=/gm)) {
      add(m[1], "Cargo.toml");
    }
  }

  return tokens;
}

export async function recommend(ctx:Context, opts:RecommendOptions={}) {
  const scanDir = opts.global ? ctx.global : ctx.project;
  const entries=readdirSync(scanDir,{withFileTypes:true});
  const files=entries.filter(e=>e.isFile()).map(e=>e.name);
  const dirs=entries.filter(e=>e.isDirectory()).map(e=>e.name);
  const reasons=new Map<string,Set<string>>();
  function signal(reason:string,...ids:string[]){
    for(const id of ids){
      const set=reasons.get(id)??new Set();
      set.add(reason);reasons.set(id,set);
    }
  }

  // Django detection
  const django=["django-patterns","django-reviewer","review-helper"];
  if(files.includes("manage.py"))signal("Django (manage.py)",...django);
  for(const name of ["requirements.txt","pyproject.toml","Pipfile","setup.cfg"]) {
    if(!files.includes(name))continue;
    const text=read(scanDir,name,512*1024)?.toString()??"";
    if(/\bfastapi\b/i.test(text))signal("FastAPI ("+name+")","fastapi-patterns","fastapi-expert");
    if(/\bpytest\b/i.test(text))signal("pytest ("+name+")","pytest-skill","python-testing");
    if(/(?:^|[\s"'])django(?:[\s"'<>~=!\[]|$)/im.test(text))signal("Django ("+name+")",...django);
  }

  // Terraform detection
  if(files.some(n=>n.endsWith(".tf"))||dirs.includes("terraform"))signal("Terraform (*.tf, terraform/)","terraform-engineer","terraform-validator");

  // Node.js / TypeScript detection
  if(files.includes("package.json")){
    signal("Node.js (package.json)","backend-patterns","coding-standards");
    const pkgText=read(scanDir,"package.json",512*1024)?.toString()??"";
    const deps=new Set<string>();
    try {
      const pkg=JSON.parse(pkgText);
      for(const section of ["dependencies","devDependencies","peerDependencies","optionalDependencies"]){
        const values=pkg?.[section];
        if(values && typeof values==="object")for(const key of Object.keys(values))deps.add(key);
      }
    } catch {
      // An incomplete manifest must not suppress independent filesystem signals.
    }
    if(deps.has("vitest"))signal("Vitest (package.json)","vitest-skill","vitest");
    if(deps.has("@playwright/test")||deps.has("playwright"))signal("Playwright (package.json)","playwright","playwright-expert");
    if(deps.has("typescript"))signal("TypeScript (package.json)","typescript-pro","typescript-best-practices");
    if(deps.has("react"))signal("React (package.json)","react-best-practices","frontend-design");
    if(deps.has("next"))signal("Next.js (package.json)","nextjs-developer","nextjs-app-router","vercel-nextjs");
    if(deps.has("vue"))signal("Vue (package.json)","vue-best-practices");
    if(deps.has("svelte"))signal("Svelte (package.json)","svelte-best-practices");
    if(deps.has("express"))signal("Express (package.json)","express-api-patterns");
    if(deps.has("fastify"))signal("Fastify (package.json)","fastify-patterns");
    if(deps.has("pg")||deps.has("postgres")||deps.has("drizzle-orm")||deps.has("@prisma/client"))
      signal("PostgreSQL (package.json)","postgres","postgresql","postgres-patterns","postgres-pro");
  }
  if(files.includes("tsconfig.json"))signal("TypeScript (tsconfig.json)","ts-strict-guard","typescript-pro");

  // Cloudflare detection
  if(files.includes("wrangler.toml")||files.includes("wrangler.jsonc")||files.includes("wrangler.json"))
    signal("Cloudflare (wrangler config)","cloudflare","wrangler","cloudflare-workers","cloudflare-skills");

  // Go detection
  if(files.includes("go.mod"))signal("Go (go.mod)","golang-patterns");

  // Rust detection
  if(files.includes("Cargo.toml"))signal("Rust (Cargo.toml)","rust-patterns");

  // Docker detection
  if(files.some(n=>/^Dockerfile(?:\.|$)|^(?:docker-)?compose\.ya?ml$/i.test(n)))signal("Docker (Dockerfile / Compose)","docker-patterns","dockerfile-validator");

  // Kubernetes detection
  if(dirs.some(n=>["k8s","kubernetes","charts"].includes(n))||files.includes("Chart.yaml"))signal("Kubernetes (manifests or charts)","kubernetes-specialist","k8s-yaml-validator");

  // CI/CD detection
  if(dirs.includes(".github")&&readdirSync(scanDir+"/.github",{withFileTypes:true}).some(n=>n.name==="workflows"&&n.isDirectory()))signal("CI (.github/workflows)","github-actions","github-actions-validator");
  if(files.includes(".gitlab-ci.yml"))signal("CI (.gitlab-ci.yml)","gitlab-ci-validator");

  // Python detection
  if(files.includes("pyproject.toml")||files.includes("setup.py")||files.includes("requirements.txt")){
    signal("Python (project files)","python-patterns","python-best-practices");
    const pyFiles=files.filter(f=>f.endsWith(".py"));
    if(pyFiles.length>0)signal("Python code (*.py)","python-best-practices");
  }

  // Java detection
  if(files.includes("pom.xml")||files.includes("build.gradle")||files.includes("build.gradle.kts")){
    signal("Java (build file)","java-best-practices","spring-boot-patterns");
  }

  // Ruby detection
  if(files.includes("Gemfile")||files.includes("Rakefile")){
    signal("Ruby (Gemfile/Rakefile)","ruby-best-practices","rails-patterns");
  }

  // PHP detection
  if(files.includes("composer.json")){
    signal("PHP (composer.json)","php-best-practices","laravel-patterns");
  }

  // .NET detection
  if(files.some(n=>n.endsWith(".csproj")||n.endsWith(".sln"))){
    signal(".NET (csproj/sln)","dotnet-best-practices","csharp-patterns");
  }

  // Mobile detection
  if(files.includes("pubspec.yaml"))signal("Flutter (pubspec.yaml)","flutter-best-practices");
  if(files.includes("Podfile")||files.includes("Package.swift"))signal("iOS/Swift (Podfile/Package.swift)","swift-best-practices");

  // Database detection
  if(dirs.includes("prisma")&&readdirSync(scanDir+"/prisma").includes("schema.prisma"))
    signal("Prisma (schema.prisma)","prisma-patterns","postgres","postgresql");
  if(files.includes("dbt_project.yml"))signal("dbt (dbt_project.yml)","dbt-patterns");
  if(files.some(n=>n.endsWith(".sql")))signal("SQL (*.sql)","sql-best-practices");

  // Testing detection
  if(dirs.some(n=>["test","tests","__tests__","spec"].includes(n)))signal("Tests (test directories)","testing-patterns","jest-patterns");

  // Documentation detection
  if(files.includes("README.md")||dirs.includes("docs"))signal("Documentation (README/docs)","documentation-writer");

  // Security detection
  if(files.includes(".env.example")||files.includes("secrets.yml"))signal("Security config (.env/secrets)","security-audit");

  // Host detection
  if(dirs.includes(".claude"))signal("Claude Code (.claude/)","claude-code-helper");
  if(dirs.includes(".cursor"))signal("Cursor (.cursor/)","cursor-helper");
  if(dirs.includes(".codex"))signal("Codex (.codex/)","codex-helper");
  if(dirs.includes(".gemini"))signal("Gemini (.gemini/)","gemini-helper");
  if(dirs.includes(".github"))signal("GitHub (.github/)","github-helper");

  const dynamicTokens=extractDynamicStackTokens(scanDir,files);
  if(!reasons.size && !dynamicTokens.size)return [];
  const scope=opts.global?"global":"project";
  const installedMap=new Map<string,string>();
  try {
    for(const entry of list(ctx,undefined,scope)){
      installedMap.set(`${entry.source}:${entry.kind}:${entry.id}`,entry.version);
    }
  } catch {
    // Missing or unreadable state must not block recommendation discovery.
  }
  const resolver=createResolver(ctx,{offline:true,dryRun:true});
  const current=(await resolver.list()).filter(x=>["skill","agent","mcp"].includes(x.manifest.kind));
  const legacy=await resolver.visibleLegacy("stable");
  const result:Recommendation[]=[];
  const seenRefs=new Set<string>();
  for(const [id,signals] of reasons){
    const choices=current.filter(x=>x.manifest.id===id && installRoute(x)!=="catalog");
    for(const choice of choices){
      const m=choice.manifest;
      const ref=keyOf(m);
      if(seenRefs.has(ref))continue;
      seenRefs.add(ref);
      const installedVersion=installedMap.get(ref);
      result.push({kind:m.kind,ref,installRef:ref,installRoute:installRoute(choice),version:m.version,targets:m.targets,reasons:[...signals],installed:installedVersion!==undefined,installedVersion});
    }
    const v1=legacy.find(s=>s.id===id);
    if(v1&&!choices.some(({manifest:m})=>m.kind==="skill"&&m.upstream?.startsWith(v1.repoUrl))){
      const ref="legacy:skill:"+id;
      if(seenRefs.has(ref))continue;
      seenRefs.add(ref);
      const installedVersion=installedMap.get(ref);
      result.push({kind:"skill",ref,installRef:ref,installRoute:"legacy",version:v1.version,targets:v1.targets,reasons:[...signals],installed:installedVersion!==undefined,installedVersion});
    }
  }

  // Dynamic dependency matching: surface installable packages for stacks not in static rules.
  if(dynamicTokens.size>0){
    const routable=current.filter(x=>installRoute(x)!=="catalog").map(choice=>({choice,skill:asSkill(choice)}));
    const routableLegacy=legacy;
    for(const [token,reason] of dynamicTokens){
      const {score}=ranker([token]);
      const hits:Array<{score:number;rec:Recommendation}>=[];
      for(const {choice,skill} of routable){
        const ref=keyOf(choice.manifest);
        if(seenRefs.has(ref))continue;
        const pts=score(skill);
        if(pts<150)continue;
        const m=choice.manifest;
        const installedVersion=installedMap.get(ref);
        hits.push({score:pts,rec:{kind:m.kind,ref,installRef:ref,installRoute:installRoute(choice),version:m.version,targets:m.targets,reasons:[`Dynamic: ${reason}`],installed:installedVersion!==undefined,installedVersion}});
      }
      for(const v1 of routableLegacy){
        const ref="legacy:skill:"+v1.id;
        if(seenRefs.has(ref))continue;
        const pts=score(v1);
        if(pts<150)continue;
        const installedVersion=installedMap.get(ref);
        hits.push({score:pts,rec:{kind:"skill",ref,installRef:ref,installRoute:"legacy",version:v1.version,targets:v1.targets,reasons:[`Dynamic: ${reason}`],installed:installedVersion!==undefined,installedVersion}});
      }
      hits.sort((a,b)=>b.score-a.score||a.rec.ref.localeCompare(b.rec.ref));
      for(const hit of hits.slice(0,2)){
        seenRefs.add(hit.rec.ref);
        result.push(hit.rec);
      }
    }
  }

  const weight=(item:{reasons:string[]})=>item.reasons.reduce((sum,reason)=>
    sum+(/^(Node.js|Python |Tests |Documentation |GitHub )/.test(reason)?1:/^Dynamic: /.test(reason)?2:3),0);
  return result.sort((a,b)=>weight(b)-weight(a)||a.ref.localeCompare(b.ref));
}
