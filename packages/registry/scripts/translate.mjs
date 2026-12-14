#!/usr/bin/env node
/**
 * 레지스트리 사전 번역 — descriptionKo / descriptionJa / descriptionZh 채우기
 *
 * 사용법:
 *   node scripts/translate.mjs [--target ko|ja|zh] [--backend auto|llm|openai|google|mymemory]
 *                              [--limit N] [--dry-run]
 *
 * 백엔드 우선순위 (auto):
 *   1. llm    : 로컬 OpenAI 호환 LLM (LOCAL_LLM_URL, LM Studio 등) — 묶음 번역, 가장 빠름
 *   2. openai : OPENAI_API_KEY (+ OPENAI_BASE_URL) — 클라우드 LLM, 빠름
 *   3. google : 무료 엔드포인트 (키 불필요) — 429 시 지수 백오프
 *   4. mymemory: 무료 API 폴백
 *
 * idempotent — 해당 언어 필드가 이미 있으면 건너뜀. 중간 저장 지원.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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
const TARGET = argOf("--target", "ko"); // ko | ja | zh
const BACKEND = argOf("--backend", "auto");
const LIMIT = Number(argOf("--limit", "0"));

const FIELD = { ko: "descriptionKo", ja: "descriptionJa", zh: "descriptionZh" }[TARGET];
if (!FIELD) {
  console.error(`✗ 알 수 없는 타깃 "${TARGET}" (ko|ja|zh)`);
  process.exit(1);
}
const LANG_NAME = { ko: "Korean", ja: "Japanese", zh: "Chinese" }[TARGET];

const LOCAL_URL = process.env.LOCAL_LLM_URL ?? "http://localhost:1234/v1";
const LOCAL_MODEL = process.env.LOCAL_LLM_MODEL ?? "local";
const OPENAI_KEY = process.env.OPENAI_API_KEY;
const OPENAI_URL = process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";
const OPENAI_MODEL = process.env.OPENAI_MODEL ?? "gpt-4o-mini";

// ---------------------------------------------------------------
// .env 자동 로딩 (cwd 및 상위 탐색)
// ---------------------------------------------------------------
(function loadDotEnv() {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const p = join(dir, ".env");
    if (existsSync(p)) {
      for (const line of readFileSync(p, "utf8").split("\n")) {
        const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
        if (m && !(m[1] in process.env) && m[2] !== "") {
          process.env[m[1]] = m[2].replace(/^"|"$/g, "");
        }
      }
      return;
    }
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
})();

// ---------------------------------------------------------------
// 백엔드 구현
// ---------------------------------------------------------------

/** OpenAI 호환 chat completions — 문장 묶음을 한 번에 번역 */
async function chatComplete(baseUrl, apiKey, model, texts) {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        {
          role: "system",
          content:
            `You translate AI-agent skill descriptions into concise ${LANG_NAME}. ` +
            "Keep technical terms (React, Git, PDF, MCP, CI/CD etc.) as-is. " +
            'Input is a JSON array of strings. Reply ONLY with a JSON array of translated strings, same order and length.',
        },
        { role: "user", content: JSON.stringify(texts) },
      ],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}`);
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content ?? "";
  const json = content.slice(content.indexOf("["), content.lastIndexOf("]") + 1);
  const parsed = JSON.parse(json);
  if (!Array.isArray(parsed) || parsed.length !== texts.length) {
    throw new Error("LLM 응답 형식 불일치");
  }
  return parsed.map((t) => String(t).trim());
}

async function translateLocalBatch(texts) {
  return chatComplete(LOCAL_URL, null, LOCAL_MODEL, texts);
}
async function translateOpenAIBatch(texts) {
  return chatComplete(OPENAI_URL, OPENAI_KEY, OPENAI_MODEL, texts);
}

/** Google 무료 엔드포인트 — 429 시 지수 백오프 */
async function translateGoogle(text, srcLang = "en") {
  const url =
    "https://translate.googleapis.com/translate_a/single?client=gtx&sl=" +
    srcLang + "&tl=" + TARGET + "&dt=t&q=" + encodeURIComponent(text);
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

/** MyMemory 무료 API */
async function translateMyMemory(text, srcLang = "en") {
  const url =
    "https://api.mymemory.translated.net/get?q=" +
    encodeURIComponent(text.slice(0, 450)) +
    `&langpair=${srcLang}|${TARGET}&de=skpm-registry@users.noreply.github.com`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (skpm-registry)" },
  });
  if (!res.ok) throw new Error(`mymemory ${res.status}`);
  const data = await res.json();
  const t = data.responseData?.translatedText ?? "";
  if (!t || /MYMEMORY WARNING|INVALID/i.test(t)) throw new Error("mymemory quota/invalid");
  return t.trim();
}

/** 한글 비율로 원본 언어 감지 — curated 스킬은 한국어 설명 */
function detectSourceLang(text) {
  const hangul = (text.match(/[\uAC00-\uD7AF]/g) ?? []).length;
  return hangul / Math.max(text.length, 1) > 0.2 ? "ko" : "en";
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
    (s) => !s[FIELD] && s.description && s.description.trim().length > 1
  );
  const targets = LIMIT > 0 ? pending.slice(0, LIMIT) : pending;

  console.log(
    `[${TARGET}] 대상: ${targets.length}개 / 전체 ${registry.skills.length}개 ` +
      `(이미 번역됨: ${registry.skills.length - pending.length}개)`
  );
  if (targets.length === 0) {
    console.log("번역할 항목이 없습니다. 완료.");
    return;
  }

  // 백엔드 결정
  let backend = BACKEND;
  if (backend === "auto") {
    if (await localAvailable()) backend = "llm";
    else if (OPENAI_KEY) backend = "openai";
    else backend = "google";
  }
  console.log(`백엔드: ${backend}\n`);

  let ok = 0;
  let fail = 0;
  const save = () => {
    if (!DRY_RUN) writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2) + "\n");
  };
  const progress = () =>
    process.stdout.write(`\r진행 ${ok + fail}/${targets.length} (성공 ${ok}, 실패 ${fail})   `);

  if (backend === "llm" || backend === "openai") {
    const fn = backend === "llm" ? translateLocalBatch : translateOpenAIBatch;
    for (let i = 0; i < targets.length; i += 10) {
      const chunk = targets.slice(i, i + 10);
      try {
        const results = await fn(chunk.map((s) => s.description));
        chunk.forEach((s, j) => (s[FIELD] = results[j]));
        ok += chunk.length;
      } catch (e) {
        console.warn(`\n⚠ 묶음 실패 (${i}~): ${e.message} — 무료 엔드포인트로 재시도`);
        for (const s of chunk) {
          const srcLang = detectSourceLang(s.description);
          try {
            s[FIELD] = await translateGoogle(s.description, srcLang);
            ok++;
          } catch {
            try {
              s[FIELD] = await translateMyMemory(s.description, srcLang);
              ok++;
            } catch {
              fail++;
            }
          }
        }
      }
      progress();
      if ((i / 10) % 20 === 19) save();
    }
  } else {
    // google → mymemory 폴백 (동시 2, 요청 간 350ms)
    let googleDownUntil = 0;
    let mmFail = 0;
    let idx = 0;
    async function worker() {
      while (idx < targets.length) {
        const s = targets[idx++];
        try {
          const srcLang = detectSourceLang(s.description);
          if (Date.now() > googleDownUntil) {
            try {
              s[FIELD] = await translateGoogle(s.description, srcLang);
            } catch {
              googleDownUntil = Date.now() + 10 * 60 * 1000; // 10분간 google 중단
              s[FIELD] = await translateMyMemory(s.description, srcLang);
            }
          } else {
            s[FIELD] = await translateMyMemory(s.description, srcLang);
          }
          ok++;
          mmFail = 0;
        } catch {
          fail++;
          mmFail++;
          if (mmFail > 15) {
            console.error("\n✗ 모든 무료 백엔드 한도 초과 — 10분 후 재개합니다.");
            await new Promise((r) => setTimeout(r, 10 * 60 * 1000));
            mmFail = 0;
          }
        }
        if ((ok + fail) % 25 === 0) {
          progress();
          save();
        }
        await new Promise((r) => setTimeout(r, mmFail > 0 ? 1500 : 350));
      }
    }
    await Promise.all(Array.from({ length: 2 }, worker));
  }

  save();
  console.log(`\n\n완료: 성공 ${ok}, 실패 ${fail}`);
  if (fail > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(`✗ 번역 실패: ${e.message}`);
  process.exit(1);
});
