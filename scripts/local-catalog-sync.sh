#!/bin/bash
set -euo pipefail
umask 077
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export GIT_TERMINAL_PROMPT=0
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
state="$HOME/Library/Caches/skillbrew-sync"
mkdir -p "$state"
if ! mkdir "$state/lock" 2>/dev/null; then
  echo "Another sync is active. Check $state/lock/pid."
  exit 1
fi
echo $$ > "$state/lock/pid"
trap 'rm -f "$state/lock/pid"; rmdir "$state/lock"' EXIT
echo "Starting Skillbrew sync $(date)"
[[ $(git branch --show-current) == main ]] || { echo "Run from main"; exit 1; }
(cd packages/registry && node --import tsx scripts/translate-catalog.mts --verify)
git fetch --no-tags origin main
base=$(git rev-parse FETCH_HEAD)
test "$(git rev-parse HEAD)" = "$base" || { echo "Local revision differs from origin/main"; exit 1; }
work="$state/run-$(date +%Y%m%d%H%M%S)-$$"
git worktree add --detach "$work" "$base"
ln -s "$root/packages/registry/node_modules" "$work/packages/registry/node_modules"
node --input-type=module - "$root/.env" "$work/.env" <<'JS'
import {parseEnv} from "node:util";
import {readFileSync,writeFileSync} from "node:fs";
const config=parseEnv(readFileSync(process.argv[2],"utf8"));
const keys=["GITHUB_TOKEN"];
writeFileSync(process.argv[3],keys.filter(k=>config[k]).map(k=>k+"="+JSON.stringify(config[k])).join("\n"),{mode:0o600,flag:"wx"});
JS
trap 'rm -f "$work/.env" "$state/lock/pid"; rmdir "$state/lock"' EXIT
cd "$work/packages/registry"
if [[ ${1:-} == --check ]]; then
  SKILLBREW_LOCAL_ENV="$root/.env" node --import tsx scripts/translate-catalog.mts --dry-run
  node --import tsx src/validate.ts
  cd "$root"
  unlink "$work/packages/registry/node_modules"
  unlink "$work/.env"
  git worktree remove "$work"
  exit 0
fi
node scripts/sync-upstream.mjs
node --env-file="$work/.env" --import tsx scripts/sync-catalog.mts
node scripts/dedupe.mjs
node scripts/fix-collection-names.mjs
node --import tsx src/validate.ts
node --import tsx --test scripts/descriptions.test.mts
node --input-type=module <<'JS'
import {readFileSync,writeFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
for (const [file,field] of [["catalog.json","items"],["registry.json","skills"]]) {
  const before=execFileSync("git",["show","HEAD:packages/registry/"+file],{maxBuffer:128*1024*1024});
  const prev=JSON.parse(before)[field];
  const next=JSON.parse(readFileSync(file,"utf8"))[field];
  const ordered=items=>items.map(x=>JSON.stringify(x)).sort();
  if(JSON.stringify(ordered(prev))===JSON.stringify(ordered(next))){
    writeFileSync(file,before);
    if(field==="items")writeFileSync("../../apps/web/public/catalog.json",before);
  }
  if(next.length < prev.length * 0.95) throw Error("Unexpected catalog reduction. Review "+file);
}
JS
status=0
SKILLBREW_LOCAL_ENV="$root/.env" node --import tsx scripts/translate-catalog.mts || status=$?
if [[ $status == 2 ]]; then
  status=0
  SKILLBREW_LOCAL_ENV="$root/.env" node --import tsx scripts/translate-catalog.mts --retry || status=$?
fi
if [[ $status != 0 && $status != 2 ]]; then
  echo "LLM unavailable. Preserved worktree at $work"
  exit "$status"
fi
cd "$work"
git add -- packages/registry/{catalog.json,registry.json,description-cache.json,skills,src/ecc-selected.json} apps/web/public/catalog.json
if ! git diff --cached --quiet; then
  git commit -m "chore(registry): sync upstream packages and local translations"
  git push origin HEAD:refs/heads/main
fi
cd "$root"
unlink "$work/packages/registry/node_modules"
unlink "$work/.env"
git worktree remove "$work"
if [[ $(git branch --show-current) == main ]] && git diff --quiet && git diff --cached --quiet; then
  git merge --ff-only origin/main
fi
echo "Finished Skillbrew sync $(date), translation status $status"
exit "$status"
