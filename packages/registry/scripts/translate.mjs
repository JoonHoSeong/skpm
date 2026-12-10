#!/usr/bin/env node
/**
 * 레지스트리 한국어 사전 번역 — descriptionKo 필드 채우기
 *
 * 백엔드 우선순위:
 *   1. local  : OpenAI 호환 로컬 LLM (LM Studio 등) — LOCAL_LLM_URL (기본 http://localhost:1234/v1)
 *               10개씩 묶음 요청. model 이름은 'local' (LM Studio 는 무시)
 *   2. google : 무료 번역 엔드포인트 (키 불필요, 1문장씩)
 *
 * 사용법:
 *   node scripts/translate.mjs [--backend auto|local|google] [--limit N] [--dry-run]
 *
 * idempotent — 이미 descriptionKo 가 있으면 건너뜀.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const REGISTRY_PATH = join(PKG_ROOT, "registry.json");

const args = process.argv.slice(2);
const argOf = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : fallback;
};
const DRY_RUN = args.includes("--dry-run");
const BACKEND = argOf("--backend", "auto");
const LIMIT = Number(argOf("--limit", "0")); // 0 = 무제한

const LOCAL_URL = process.env.LOCAL_LLM_URL ?? "http://localhost:1234/v1";
const LOCAL_MODEL = process.env.LOCAL_LLM_MODEL ?? "local";

// ---------------------------------------------------------------
// 백엔드 구현
// ---------------------------------------------------------------

/** 로컬 LLM: JSON 배열(문장들) → 한국어 JSON 배열 */
async function translateLocal(texts) {
  const res = await fetch(`${LOCAL_URL}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: LOCAL_MODEL,
      temperature: 0,
      messages: [
        {
          role: "system",
          content:
            "You translate AI-agent skill descriptions into concise Korean. " +
            "Keep technical terms (React, Git, PDF, MCP, CI/CD etc.) as-is. " +
            'Input is a JSON array of strings. Reply ONLY with a JSON array of Korean translations, same order and length.',
        },
        { role: "user", content: JSON.stringify(texts) },
      ],
    }),
  });
  if (!res.ok) throw new Error(`local LLM ${res.status}`);
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content ?? "";
  const json = content.slice(content.indexOf("["), content.lastIndexOf("]") + 1);
  const parsed = JSON.parse(json);
  if (!Array.isArray(parsed) || parsed.length !== texts.length) {
    throw new Error("local LLM 응답 형식 불일치");
  }
  return parsed.map((t) => String(t).trim());
}

/** Google 무료 엔드포인트: 단일 문장 — 429 시 지수 백오프 */
async function translateGoogle(text) {
  const url =
    "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ko&dt=t&q=" +
    encodeURIComponent(text);
  const delays = [1000, 3000, 8000, 20000, 45000];
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (skpm-registry)" },
    });
    if (res.ok) {
      const data = await res.json();
      return (data[0] ?? []).map((seg) => seg[0]).join("").trim();
    }
    if (attempt >= delays.length) throw new Error(`google ${res.status}`);
    await new Promise((r) => setTimeout(r, delays[attempt]));
  }
}

/** MyMemory 무료 API (폴백) */
async function translateMyMemory(text) {
  const url =
    "https://api.mymemory.translated.net/get?q=" +
    encodeURIComponent(text.slice(0, 450)) +
    "&langpair=en|ko&de=skpm-registry@users.noreply.github.com";
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (skpm-registry)" },
  });
  if (!res.ok) throw new Error(`mymemory ${res.status}`);
  const data = await res.json();
  const t = data.responseData?.translatedText ?? "";
  if (!t || /MYMEMORY WARNING|INVALID/i.test(t)) {
    throw new Error("mymemory quota/invalid");
  }
  return t.trim();
}

/** 폴백 사슬: google → mymemory (google 다운 감지 시 이후 항목은 즉시 mymemory) */
let googleDownUntil = 0;
let myMemoryFailures = 0;
async function translateAny(text) {
  if (Date.now() > googleDownUntil) {
    try {
      const r = await translateGoogle(text);
      return r;
    } catch {
      // google 5회 재시도 모두 실패 → 10분간 중단 (mymemory 로 전환)
      googleDownUntil = Date.now() + 10 * 60 * 1000;
    }
  }
  const r = await translateMyMemory(text);
  myMemoryFailures = 0;
  return r;
}

async function localAvailable() {
  try {
    const res = await fetch(`${LOCAL_URL}/models`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------
// 메인
// ---------------------------------------------------------------
async function main() {
  const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));
  const pending = registry.skills.filter(
    (s) => !s.descriptionKo && s.description && s.description.trim().length > 1
  );
  const targets = LIMIT > 0 ? pending.slice(0, LIMIT) : pending;

  console.log(
    `대상: ${targets.length}개 / 전체 ${registry.skills.length}개 (이미 번역됨: ${
      registry.skills.length - pending.length
    }개)`
  );
  if (targets.length === 0) {
    console.log("번역할 항목이 없습니다. 완료.");
    return;
  }

  // 백엔드 결정
  let backend = BACKEND;
  if (backend === "auto") {
    backend = (await localAvailable()) ? "local" : "google";
  }
  console.log(`백엔드: ${backend}`);

  let ok = 0;
  let fail = 0;

  async function save() {
    if (DRY_RUN) return;
    writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2) + "\n");
  }

  if (backend === "local") {
    // 10개씩 묶음
    for (let i = 0; i < targets.length; i += 10) {
      const chunk = targets.slice(i, i + 10);
      try {
        const results = await translateLocal(chunk.map((s) => s.description));
        chunk.forEach((s, j) => (s.descriptionKo = results[j]));
        ok += chunk.length;
      } catch (e) {
        console.warn(`⚠ 묶음 실패 (${i}~): ${e.message} — 개별 google 로 재시도`);
        for (const s of chunk) {
          try {
            s.descriptionKo = await translateGoogle(s.description);
            ok++;
          } catch {
            fail++;
          }
        }
      }
      process.stdout.write(`\r진행 ${Math.min(i + 10, targets.length)}/${targets.length} (성공 ${ok}, 실패 ${fail})   `);
      if ((i / 10) % 20 === 19) await save(); // 200개마다 중간 저장
    }
  } else {
    // google: 동시 2개 + 요청 간 400ms (레이트리한트 배려)
    let idx = 0;
    async function worker() {
      while (idx < targets.length) {
        const s = targets[idx++];
        try {
          s.descriptionKo = await translateAny(s.description);
          ok++;
        } catch {
          fail++;
          myMemoryFailures++;
          if (myMemoryFailures > 15) {
            console.error('\n✗ mymemory 도 한도 초과 — 10분 후 자동 재개됩니다. 프로세스는 유지됩니다.');
            await new Promise((r) => setTimeout(r, 10 * 60 * 1000));
            myMemoryFailures = 0;
          }
        }
        if ((ok + fail) % 25 === 0) {
          process.stdout.write(`\r진행 ${ok + fail}/${targets.length} (성공 ${ok}, 실패 ${fail})   `);
          await save();
        }
        await new Promise((r) => setTimeout(r, myMemoryFailures > 0 ? 1500 : 300));
      }
    }
    await Promise.all(Array.from({ length: 2 }, worker));
  }

  await save();
  console.log(`\n\n완료: 성공 ${ok}, 실패 ${fail}`);
  if (fail > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(`✗ 번역 실패: ${e.message}`);
  process.exit(1);
});
