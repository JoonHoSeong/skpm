#!/usr/bin/env node
/**
 * LLM 모델 목록 검증 스크립트
 *
 * lib/llm-providers.ts에 등록된 모델이 각 프로바이더의 실제 모델 목록에
 * 아직 존재하는지 확인하고, 사라진(EOL 등) 모델을 제거합니다.
 *
 * - 라이브 목록 조회에 성공한 프로바이더에 한해서만 제거를 반영합니다.
 *   (조회 실패·인증 오류는 모델이 없다는 증거가 아니므로 건드리지 않음)
 * - 새 후보 모델은 PR 본문에 "추천 후보"로 보고만 하고 자동 추가하지 않습니다.
 *   (채팅·추론용 선별은 사람이 확인)
 *
 * 사용법:
 *   node scripts/check-models.mjs                 # dry-run: 보고만 출력
 *   node scripts/check-models.mjs --write         # llm-providers.ts 갱신
 *   node scripts/check-models.mjs --file <path>   # 대상 파일 지정 (기본 lib/llm-providers.ts)
 *   node scripts/check-models.mjs --summary <path> --body <path>  # JSON 요약/PR 본문 출력
 *
 * 환경변수(있는 프로바이더만 검증):
 *   OPENAI_API_KEY (openai, codex) / ANTHROPIC_API_KEY / GEMINI_API_KEY 또는 GOOGLE_API_KEY
 *   nvidia는 키 없이 공개 엔드포인트를 사용합니다.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf("--" + name);
  return i >= 0 ? args[i + 1] : undefined;
};
const write = args.includes("--write");
const file = resolve(process.cwd(), opt("file") ?? "lib/llm-providers.ts");

// 후보 보고에서 제외할 비채팅 계열 모델
const NON_CHAT = /embed|rerank|guard|moderat|whisper|transcri|tts|stt|speech|audio|dall-e|clip|nvclip|detect|ocr|video|riva|arctic|pii|calibration|synthetic/i;
const CANDIDATE_CAP = 40;

/** 프로바이더별 라이브 모델 ID 목록 조회. 실패 시 null (제거 판단 보류). */
async function fetchLiveModels(key, url, env) {
  const headers = { Accept: "application/json" };
  let endpoint;
  switch (key) {
    case "nvidia":
      endpoint = url.replace(/\/+$/, "") + "/models";
      break;
    case "openai":
      if (!env.OPENAI_API_KEY) return null;
      headers.Authorization = "Bearer " + env.OPENAI_API_KEY;
      endpoint = url.replace(/\/+$/, "") + "/models";
      break;
    case "codex": // Responses API URL → OpenAI models 엔드포인트
      if (!env.OPENAI_API_KEY) return null;
      headers.Authorization = "Bearer " + env.OPENAI_API_KEY;
      endpoint = url.replace(/\/responses\/?$/, "") + "/models";
      break;
    case "anthropic":
      if (!env.ANTHROPIC_API_KEY) return null;
      headers["x-api-key"] = env.ANTHROPIC_API_KEY;
      headers["anthropic-version"] = "2023-06-01";
      endpoint = url.replace(/\/messages\/?$/, "") + "/models?limit=1000";
      break;
    case "gemini":
      const geminiKey = env.GEMINI_API_KEY ?? env.GOOGLE_API_KEY;
      if (!geminiKey) return null;
      endpoint = url.replace(/\/+$/, "") + `/models?pageSize=1000&key=${encodeURIComponent(geminiKey)}`;
      break;
    default: // litellm, custom — 고정 엔드포인트 없음
      return null;
  }
  try {
    const res = await fetch(endpoint, { headers, signal: AbortSignal.timeout(15000), cache: "no-store" });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const data = await res.json();
    let ids;
    if (key === "gemini") ids = (data.models ?? []).map(m => (m.name ?? "").replace(/^models\//, ""));
    else ids = (data.data ?? data.models ?? []).map(m => m.id ?? m.name).filter(Boolean);
    // 빈 목록은 조회 실패로 간주 (실수로 전부 지우는 것 방지)
    if (!Array.isArray(ids) || ids.length === 0) return { error: "empty list" };
    return { ids };
  } catch (e) {
    return { error: e?.message ?? String(e) };
  }
}

const source = readFileSync(file, "utf8");
const blockRe = /([a-zA-Z]+):\s*\{\s*name:\s*"([^"]*)",\s*url:\s*"([^"]*)",\s*models:\s*\[([^\]]*)\]\s*\}/g;

const report = [];
let updated = source;
let cursor = 0; // blockRe 치환 중 오프셋 보존용

const blocks = [...source.matchAll(blockRe)];
if (blocks.length === 0) {
  console.error(`No provider blocks found in ${file}`);
  process.exit(1);
}

for (const m of blocks) {
  const [full, key, name, url, modelsRaw] = m;
  let curated;
  try {
    curated = JSON.parse("[" + modelsRaw + "]");
  } catch {
    report.push({ provider: key, name, status: "parse-error" });
    continue;
  }
  const live = await fetchLiveModels(key, url, process.env);
  const entry = { provider: key, name, curatedCount: curated.length };

  // 선별 목록이 없으면(사용자 직접 입력 프로바이더) 검증할 것이 없다
  if (curated.length === 0) {
    entry.status = "no-curated-list";
    report.push(entry);
    continue;
  }

  if (live === null) {
    entry.status = "skipped"; // 키 미설정 또는 자동 검증 불가
  } else if (live.error) {
    entry.status = "fetch-failed";
    entry.error = live.error;
  } else {
    const liveSet = new Set(live.ids);
    const kept = curated.filter(id => liveSet.has(id));
    const removed = curated.filter(id => !liveSet.has(id));
    entry.status = "verified";
    entry.keptCount = kept.length;
    entry.removed = removed;
    entry.candidates = live.ids
      .filter(id => !curated.includes(id))
      .filter(id => !NON_CHAT.test(id))
      .slice(0, CANDIDATE_CAP);

    if (removed.length > 0) {
      const replacement = full.replace(
        `models: [${modelsRaw}]`,
        `models: [${kept.map(id => JSON.stringify(id)).join(", ")}]`
      );
      const at = updated.indexOf(full, cursor);
      if (at >= 0) {
        updated = updated.slice(0, at) + replacement + updated.slice(at + full.length);
        cursor = at + replacement.length;
      }
    }
  }
  report.push(entry);
}

const removedAny = report.some(r => r.removed?.length > 0);

// 콘솔 보고
for (const r of report) {
  if (r.status === "verified") {
    console.log(`✅ ${r.provider}: ${r.keptCount}/${r.curatedCount} verified${r.removed.length ? `, removed: ${r.removed.join(", ")}` : ""}${r.candidates.length ? `, candidates: ${r.candidates.length}` : ""}`);
  } else if (r.status === "skipped" || r.status === "no-curated-list") {
    console.log(`⏭️  ${r.provider}: skipped (${r.status === "skipped" ? "no key / not checkable" : "user-entered model, no curated list"})`);
  } else {
    console.log(`⚠️  ${r.provider}: ${r.status}${r.error ? ` (${r.error})` : ""} — list unchanged`);
  }
}

const summaryPath = opt("summary");
if (summaryPath) writeFileSync(resolve(summaryPath), JSON.stringify(report, null, 2));

const bodyPath = opt("body");
if (bodyPath) {
  const lines = ["## LLM 모델 목록 검증 결과", ""];
  for (const r of report) {
    if (r.status === "verified") {
      lines.push(`### ${r.name} (\`${r.provider}\`) — ${r.keptCount}/${r.curatedCount} 검증 통과`);
      if (r.removed.length) lines.push(...r.removed.map(id => `- 🗑️ 제거: \`${id}\``));
      if (r.candidates.length) {
        lines.push("", "<details><summary>신규 후보 (자동 추가 안 함 — 선별 필요)</summary>", "");
        lines.push(...r.candidates.map(id => `- \`${id}\``));
        lines.push("", "</details>");
      }
      lines.push("");
    } else {
      lines.push(`### ${r.name} (\`${r.provider}\`) — ${r.status}${r.error ? `: ${r.error}` : ""}, 변경 없음`, "");
    }
  }
  writeFileSync(resolve(bodyPath), lines.join("\n"));
}

if (write && updated !== source) {
  writeFileSync(file, updated);
  console.log(`\n📝 Updated ${file}`);
} else if (write) {
  console.log("\n(no changes to write)");
}
process.exit(removedAny && !write ? 0 : 0);
