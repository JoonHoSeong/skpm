import { test } from "node:test";
import assert from "node:assert/strict";
import { isNonSearchPrompt, parseAssistantDirectives } from "../lib/assistant-intent";

test("detects greetings and general questions as non-search prompts", () => {
  assert.equal(isNonSearchPrompt("안녕하세요"), true);
  assert.equal(isNonSearchPrompt("hi!"), true);
  assert.equal(isNonSearchPrompt("고마워요"), true);
  assert.equal(isNonSearchPrompt("skillbrew가 뭐야?"), true);
  assert.equal(isNonSearchPrompt("how does this work?"), true);
});

test("keeps explicit skill search prompts enabled", () => {
  assert.equal(isNonSearchPrompt("장고 보안 스킬 추천해줘"), false);
  assert.equal(isNonSearchPrompt("find terraform test skill"), false);
  assert.equal(isNonSearchPrompt("어떻게 사용하는지 설명해주고 도커 스킬도 찾아줘"), false);
});

test("suppresses KEYWORDS and PICKS when INTENT: chat or suppressSearch is set", () => {
  const validIds = new Set(["django-security", "terraform-test"]);
  const content = "안녕하세요!\nKEYWORDS: django, security\nPICKS: django-security\nINTENT: chat";
  assert.deepEqual(parseAssistantDirectives(content, validIds, false), {
    intent: "chat",
    keywords: [],
    picks: [],
  });

  const noIntentContent = "여기 안내입니다.\nKEYWORDS: django\nPICKS: django-security";
  assert.deepEqual(parseAssistantDirectives(noIntentContent, validIds, true), {
    intent: "chat",
    keywords: [],
    picks: [],
  });
});

test("parses valid KEYWORDS and filters hallucinated PICKS for search intent", () => {
  const validIds = new Set(["django-security", "terraform-test"]);
  const content = "추천드립니다.\nKEYWORDS: django, security, auth\nPICKS: django-security, fake-skill";
  assert.deepEqual(parseAssistantDirectives(content, validIds, false), {
    intent: "search",
    keywords: ["django", "security", "auth"],
    picks: ["django-security"],
  });
});
