import {spawnSync} from 'node:child_process';
const queries={
  "terraform": "terraform",
  "django": "django",
  "playwright": "playwright",
  "fastapi": "fastapi",
  "docker": "docker",
  "vitest": "vitest",
  "terraform test": "terraform-test",
  "django security": "django-security",
  "웹 테스트": "webapp-testing|playwright|web-testing|browser-testing",
  "코드 리뷰": "code-review",
  "파이썬 테스트": "python-test|pytest",
  "도커": "docker",
  "리액트 테스트": "react-test|testing-react",
  "깃허브 액션": "github-actions",
  "쿠버네티스": "kubernetes|k8s",
  "장고 보안": "django-security",
  "테라폼": "terraform",
  "타입스크립트": "typescript",
  "postgres": "postgres",
  "react testing": "react-test|testing-react",
  "github actions": "github-actions",
  "dockerfile": "dockerfile",
  "pytest": "pytest|python-test",
  "kubernetes": "kubernetes|k8s"
};
// Usage: node test/search-benchmark.mjs dist/index.js --compact
// Pass --find and an installed skills binary to opt in to remote search.
const remote=process.argv[2]==="--find";
const samples=[];
for(const [q,pattern] of Object.entries(queries)){
  const start=performance.now();
  const run=remote
    ? spawnSync(process.argv[3],["find",...q.split(" ")],{timeout:45000,env:{...process.env,DO_NOT_TRACK:"1",NO_COLOR:"1"}})
    : spawnSync(process.execPath,[process.argv[2]??"dist/index.js","search",...q.split(" "),"--offline","--limit","5","--json",...process.argv.slice(3)]);
  if(run.error)throw run.error;
  const ms=Math.round(performance.now()-start);
  const ids=run.status ? [] : remote
    ? Array.from(run.stdout.toString().matchAll(/^\S+\/\S+@([^\s]+)/gm),m=>m[1]).slice(0,5)
    : JSON.parse(run.stdout).result.results.map(s=>s.id);
  const hit=ids.findIndex(id=>new RegExp(pattern,"i").test(id));
  samples.push({ms,hit,status:run.status,bytes:run.stdout.length});
  console.log(JSON.stringify([q,ms,run.status,run.stdout.length,ids,pattern]));
}
const ok=samples.filter(s=>s.status===0).sort((a,b)=>a.ms-b.ms);
const n=ok.length;
console.error(JSON.stringify({queries:samples.length,success:n,hit1:ok.filter(s=>s.hit===0).length,
  hit5:ok.filter(s=>s.hit>=0).length,bytes:ok.reduce((sum,s)=>sum+s.bytes,0),
  medianMs:n?(ok[(n-1)>>1].ms+ok[n>>1].ms)/2:null,p95Ms:ok[Math.ceil(.95*n)-1]?.ms}));
if(n!==samples.length)process.exitCode=1;
