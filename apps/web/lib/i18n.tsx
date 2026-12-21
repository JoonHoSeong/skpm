/**
 * 경량 i18n — 라우팅 변경 없이 클라이언트 컨텍스트 + localStorage 로 언어 전환
 * 지원 언어: ko(한국어) en(영어) ja(일본어) zh(중국어)
 */
"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

export const LOCALES = ["ko", "en", "ja", "zh"] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_LABELS: Record<Locale, string> = {
  ko: "한국어",
  en: "English",
  ja: "日本語",
  zh: "中文",
};

type Dict = Record<string, string>;

const ko: Dict = {
  "nav.npm": "npm",
  "nav.settings": "⚙️ 설정",
  "nav.login": "🔑 로그인",
  "nav.logout": "로그아웃",
  "nav.theme": "테마",

  "hero.title": "AI 에이전트 스킬 패키지 매니저",
  "hero.subtitle": "Claude Code, Codex, Cursor 등에서 사용할 스킬 {count}개를 검색하고 원문과 출처를 확인하세요.",
  "hero.synced": "최근 동기화: {date} · 금일 업데이트 {count}개",
  "search.updatedToday": "금일 업데이트 ({count})",
  "badge.updatedToday": "금일 업데이트",
  "search.official": "공식 ({count})",
  "search.featured": "인기·추천 ({count})",
  "badge.official": "공식",
  "badge.featured": "인기",

  "stats.skills": "전체 패키지",
  "stats.skills.tip": "검증된 GitHub 출처에서 자동 수집한 스킬·에이전트·규칙·명령·Hook·MCP 전체 개수입니다.",
  "stats.korean": "한국어 요약",
  "stats.korean.tip": "현재 선택한 언어(한국어)로 설명이 제공되는 패키지 수입니다.",
  "stats.categories": "카테고리",
  "stats.categories.tip": "스킬이 태그로 분류된 주제의 수입니다. 보안, 테스트, 디자인, 데이터, 과학 등의 카테고리가 있으며 검색창 아래 칩으로 필터링할 수 있습니다.",
  "stats.sources": "검증된 출처",
  "stats.sources.tip": "스킬을 수집한 GitHub 출처의 수입니다. awesome 리스트, 공식 레포(Anthropic, NVIDIA 등)만 등록해 두었으며, 매일 자동으로 동기화됩니다.",
  "stats.targets": "설치 가능 도구",
  "stats.targets.tip": "claude, cursor, windsurf, codex, antigravity, gemini, copilot, opencode, cline, roo, kiro, pi, hermes, harness — 도구별 표준 경로에 자동 설치됩니다. 설치 명령어는 카드 선택 후 생성할 수 있습니다.",
  "stats.price": "이용 요금",
  "stats.price.value": "무료",
  "stats.price.tip": "오픈소스 프로젝트로 모든 기능이 무료입니다. 레지스트리는 매일 자동으로 업데이트됩니다.",

  "disclaimer": "⚠️ 이 레지스트리의 스킬은 커뮤니티 및 제3자가 작성한 것으로, Skillbrew은 원본 저장소의 파일을 그대로 전달합니다. 설치 전 반드시 GitHub에서 원문(SKILL.md)을 확인하시고, 스킬의 선택과 설치·사용에 따른 책임은 사용자 본인에게 있습니다.",
  "banner.title": "🤖 AI 에이전트 사용자라면 — 메타 스킬을 설치하세요",
  "banner.desc": "메타 스킬을 등록하면 “이 프로젝트에 맞는 Terraform 스킬을 찾아 줘”처럼 요청할 수 있습니다. 후보를 비교한 뒤 설치할 스킬을 선택하세요.",
  "banner.cta": "메타 스킬 가이드 →",

  "search.placeholder": "{count}개 스킬 검색… 한글도 됩니다 (예: 보안, 디버깅, 테스트)",
  "search.all": "전체",
  "search.results": "{count}개 결과",
  "search.showing": "{shown}개 표시 중",
  "search.selected": "{count}개 선택됨",
  "search.aiActive": "✨ AI 키워드 {count}개 적용 중",
  "search.loadMore": "더 보기 ({count}개 남음)",
  "search.noResults": "\"{query}\" 에 해당하는 스킬이 없습니다.",
  "search.card.github": "GitHub 원문 ↗",
  "search.card.copy": "npx 복사",
  "search.card.copied": "복사됨 ✓",
  "card.select": "선택",
  "card.deselect": "선택 해제",

  "ai.title": "AI 검색",
  "ai.subtitle": "(등록한 LLM → 없으면 Chrome 내장 AI)",
  "ai.checking": "AI 상태 확인 중…",
  "ai.search": "AI 검색",
  "ai.processing": "AI 처리 중…",
  "ai.placeholder": "예: PDF 다루는 스킬 찾아줘 / 코드 리뷰 잘하는 에이전트용",
  "ai.keywords": "AI가 추출한 검색 키워드 — 아래 키워드 중 하나라도 포함된 스킬을 표시합니다:",
  "ai.clear": "✕ 키워드 지우기",
  "ai.badge.llm": "🟢 등록된 LLM 사용 중 · {model}",
  "ai.badge.chrome": "🔵 Chrome 내장 AI 사용 중",
  "ai.badge.none": "🟡 Chrome 내장 AI 사용 불가",
  "ai.register": "개인 LLM 등록하기 →",
  "ai.notChrome": "⚠️ 현재 브라우저에서는 Chrome 내장 AI를 사용할 수 없습니다. ⚙️ 설정에서 개인 LLM을 등록하면 브라우저와 무관하게 AI 검색을 쓸 수 있습니다.",
  "ai.oldChrome": "⚠️ Chrome 버전이 낮습니다 (필요: 138+). 업데이트하거나 ⚙️ 설정에서 개인 LLM을 등록해 주세요.",
  "ai.flagOff": "⚠️ Chrome 내장 AI가 설정에서 꺼져 있습니다:",
  "ai.flagOff1": "→ Enabled",
  "ai.flagOff2": "→ Enabled BypassPerfRequirement",
  "ai.flagOff3": "Relaunch 후 복귀",
  "ai.flagOffAlt": "또는 ⚙️ 설정에서 개인 LLM을 등록하면 이 과정 없이 바로 사용할 수 있습니다.",
  "ai.downloadable": "API는 켜져 있지만 AI 모델 다운로드가 필요합니다: chrome://components → \"Optimization Guide On Device Model\" → 다운로드",
  "ai.downloading": "⏳ AI 모델을 다운로드하는 중입니다.",
  "ai.insecure": "⚠️ 내장 AI는 보안 연결(https 또는 localhost)에서만 동작합니다.",
  "ai.retry": "다시 확인",
  "ai.copyAddr": "주소 복사",
  "ai.errorParse": "AI 응답을 해석하지 못했습니다. 다시 시도해 주세요.",
  "ai.needLogin": "AI 검색에 등록한 LLM을 쓰려면 로그인 후 ⚙️ 설정에서 등록하세요. 지금은 Chrome 내장 AI를 사용합니다.",

  "modal.close": "닫기",
  "modal.translated": "🇰🇷 레지스트리에 사전 번역된 요약입니다. 영어 원문은 GitHub에서 확인할 수 있습니다.",
  "modal.installHint": "다른 도구/전역 설치 등 모든 옵션은 카드의 ✓ 체크 후 ⚡ 설치 명령어 생성 에서 만들 수 있습니다.",
  "modal.github": "GitHub에서 SKILL.md 원문 보기 ↗",
  "modal.responsibility": "설치 전 원문을 확인하세요. 설치·사용에 따른 책임은 사용자 본인에게 있습니다.",

  "gen.title": "설치 명령어 생성",
  "gen.selected": "{count}개 선택",
  "gen.target": "타깃 도구",
  "gen.targetHint": "(여러 개 선택 가능 — 각 타깃별 명령어가 생성됩니다)",
  "gen.scope": "설치 범위",
  "gen.project": "📁 이 프로젝트에만",
  "gen.global": "🌐 전역 (모든 프로젝트)",
  "gen.scopeProject": "현재 프로젝트 루트의 표준 경로(.claude/skills, .agents/skills, .cursor/rules 등)에 설치됩니다.",
  "gen.scopeGlobal": "홈 디렉터리의 표준 경로(~/.claude/skills, ~/.gemini/config/skills, ~/.pi/agent/skills 등)에 설치됩니다.",
  "gen.customDir": "custom 기준 디렉터리",
  "gen.customDirGlobal": "(전역이므로 절대 경로)",
  "gen.customDirInvalid": "안전하지 않거나 잘못된 디렉터리 경로입니다. 공백·특수문자·민감한 숨김 디렉터리(.ssh, .aws 등)나 상위 경로(..)는 사용할 수 없습니다.",
  "gen.forceWarn": "⚠️ {count}개 스킬이 이 타깃을 공식 지원하지 않습니다. 호환성을 확인한 뒤 설치하세요.",
  "gen.generated": "생성된 명령어",
  "gen.targetCount": "{count}개 타깃",
  "gen.copyAll": "전체 복사",
  "gen.copy": "복사",
  "gen.noTarget": "타깃 도구를 하나 이상 선택하세요.",
  "gen.pasteHint": "명령어를 그대로 터미널에 붙여넣으면 설치됩니다. 설치 범위: {scope} · 여러 줄을 한 번에 붙여넣어도 순서대로 실행됩니다.",

  "settings.title": "⚙️ 설정",
  "settings.desc": "AI 검색에 사용할 LLM 엔드포인트와 키를 등록하세요. 키는 서버에 암호화(AES-256-GCM)되어 저장되며 브라우저로 다시 전송되지 않습니다. 미설정 시 Chrome 내장 AI를 사용합니다.",
  "settings.loading": "확인 중…",
  "settings.loginTab": "로그인",
  "settings.signupTab": "회원가입",
  "settings.username": "아이디 (3~20자 영문/숫자)",
  "settings.password": "비밀번호 (8자 이상)",
  "settings.loginBtn": "로그인",
  "settings.signupBtn": "회원가입",
  "settings.loggedIn": "🔐 {name} 님으로 로그인 중",
  "settings.logout": "로그아웃",
  "settings.llmTitle": "✨ AI 검색용 LLM (OpenAI 호환)",
  "settings.llmDesc": "OpenAI, OpenRouter, Together, LM Studio 등 OpenAI 호환 API를 등록하면 Chrome 내장 AI보다 빠른 AI 검색을 사용합니다.",
  "settings.llmSaved": "등록됨:",
  "settings.llmUrl": "엔드포인트 URL (https://api.openai.com/v1)",
  "settings.llmModel": "모델명 (gpt-4o-mini 등)",
  "settings.llmKey": "API 키 (sk-...)",
  "settings.llmKeyExisting": "API 키 ({masked} — 변경 시에만 입력)",
  "settings.saveLlm": "LLM 설정 저장",
  "settings.deleteLlm": "등록된 LLM 삭제",
  "settings.deletedLlm": "✓ 등록된 LLM 설정을 삭제했습니다.",
  "settings.saved": "✓ 저장 완료 — AI 검색이 등록한 LLM을 사용합니다.",
  "settings.note": "참고: 등록한 키가 없으면 AI 검색은 Chrome 내장 AI(로컬 처리)로 동작합니다. 일반 검색(한글 동의어 포함)은 로그인과 무관하게 항상 사용 가능합니다.",

  "footer": "Skillbrew — 오픈소스 AI 에이전트 스킬 패키지 매니저",
  "back": "← 레지스트리로 돌아가기",
};

const en: Dict = {
  "nav.npm": "npm",
  "nav.settings": "⚙️ Settings",
  "nav.login": "🔑 Sign in",
  "nav.logout": "Sign out",
  "nav.theme": "Theme",

  "hero.title": "AI Agent Skill Package Manager",
  "hero.subtitle": "Search {count} skills for Claude Code, Codex, Cursor and more. Review each skill and its source before installing.",
  "hero.synced": "Last sync: {date} · {count} updated today",
  "search.updatedToday": "Updated today ({count})",
  "badge.updatedToday": "Updated",
  "search.official": "Official ({count})",
  "search.featured": "Popular ({count})",
  "badge.official": "Official",
  "badge.featured": "Popular",

  "stats.skills": "Total packages",
  "stats.skills.tip": "Total skills, agents, rules, commands, hooks, and MCP servers auto-collected from verified GitHub sources.",
  "stats.korean": "English summaries",
  "stats.korean.tip": "Number of packages with descriptions available in your selected language (English).",
  "stats.categories": "Categories",
  "stats.categories.tip": "Number of topics skills are tagged with — security, testing, design, data, science, and more. Filter via the chips under the search box.",
  "stats.sources": "Verified sources",
  "stats.sources.tip": "Number of GitHub sources we collect from. Only awesome lists and official repos (Anthropic, NVIDIA, …) are registered, synced automatically every day.",
  "stats.targets": "Installable tools",
  "stats.targets.tip": "claude, cursor, windsurf, codex, antigravity, gemini, copilot, opencode, cline, roo, kiro, pi, hermes, harness — installed into each tool's standard path. Build install commands after selecting cards.",
  "stats.price": "Price",
  "stats.price.value": "Free",
  "stats.price.tip": "Open source — every feature is free. The registry updates automatically every day.",

  "disclaimer": "⚠️ Skills in this registry are written by the community and third parties; Skillbrew passes through files from the original repositories as-is. Always review the source (SKILL.md) on GitHub before installing — you are responsible for choosing, installing, and using any skill.",
  "banner.title": "🤖 Using an AI agent? Install the meta skill",
  "banner.desc": "Give this skill to your agent and it runs the search → info → approve → add workflow on its own from a single request.",
  "banner.cta": "Meta skill guide →",

  "search.placeholder": "Search {count} skills… (e.g. security, debugging, tests)",
  "search.all": "All",
  "search.results": "{count} results",
  "search.showing": "showing {shown}",
  "search.selected": "{count} selected",
  "search.aiActive": "✨ {count} AI keywords applied",
  "search.loadMore": "Load more ({count} left)",
  "search.noResults": "No skills match \"{query}\".",
  "search.card.github": "View on GitHub ↗",
  "search.card.copy": "Copy npx",
  "search.card.copied": "Copied ✓",
  "card.select": "Select",
  "card.deselect": "Deselect",

  "ai.title": "AI Search",
  "ai.subtitle": "(your LLM → falls back to Chrome built-in AI)",
  "ai.checking": "Checking AI availability…",
  "ai.search": "AI Search",
  "ai.processing": "AI working…",
  "ai.placeholder": "e.g. find skills for PDF work / an agent for code review",
  "ai.keywords": "Keywords extracted by AI — shows skills matching any of them:",
  "ai.clear": "✕ Clear keywords",
  "ai.badge.llm": "🟢 Using your LLM · {model}",
  "ai.badge.chrome": "🔵 Using Chrome built-in AI",
  "ai.badge.none": "🟡 Chrome built-in AI unavailable",
  "ai.register": "Register your LLM →",
  "ai.notChrome": "⚠️ Chrome built-in AI is unavailable in this browser. Register your own LLM in ⚙️ Settings to use AI search from any browser.",
  "ai.oldChrome": "⚠️ Chrome version is too old (138+ required). Update Chrome or register your LLM in ⚙️ Settings.",
  "ai.flagOff": "⚠️ Chrome built-in AI is turned off in settings:",
  "ai.flagOff1": "→ Enabled",
  "ai.flagOff2": "→ Enabled BypassPerfRequirement",
  "ai.flagOff3": "Relaunch and come back",
  "ai.flagOffAlt": "Or register your own LLM in ⚙️ Settings to skip these steps.",
  "ai.downloadable": "The API is on but the AI model needs downloading: chrome://components → \"Optimization Guide On Device Model\" → Download",
  "ai.downloading": "⏳ Downloading the AI model…",
  "ai.insecure": "⚠️ Built-in AI only works on secure connections (https or localhost).",
  "ai.retry": "Re-check",
  "ai.copyAddr": "Copy URL",
  "ai.errorParse": "Could not parse the AI response. Please try again.",
  "ai.needLogin": "Sign in and register an LLM in ⚙️ Settings to use it for AI search. Using Chrome built-in AI for now.",

  "modal.close": "Close",
  "modal.translated": "🇰🇷 Pre-translated summary from the registry. See GitHub for the English original.",
  "modal.installHint": "For other tools or global installs, check the cards with ✓ and use ⚡ Generate install commands.",
  "modal.github": "View SKILL.md on GitHub ↗",
  "modal.responsibility": "Review the source before installing. You are responsible for installation and usage.",

  "gen.title": "Generate install commands",
  "gen.selected": "{count} selected",
  "gen.target": "Target tools",
  "gen.targetHint": "(select multiple — one command per target)",
  "gen.scope": "Install scope",
  "gen.project": "📁 This project only",
  "gen.global": "🌐 Global (all projects)",
  "gen.scopeProject": "Installed into the current project root (.claude/skills, .agents/skills, .cursor/rules, …).",
  "gen.scopeGlobal": "Installed into your home directory (~/.claude/skills, ~/.gemini/config/skills, ~/.pi/agent/skills, …).",
  "gen.customDir": "Custom base directory",
  "gen.customDirGlobal": "(absolute path required for global)",
  "gen.customDirInvalid": "Invalid or unsafe directory path. Parent traversal (..), shell characters, and sensitive directories (.ssh, .aws, etc.) are not allowed.",
  "gen.forceWarn": "⚠️ {count} skill(s) don't officially support this target. Verify compatibility before installing.",
  "gen.generated": "Generated commands",
  "gen.targetCount": "{count} targets",
  "gen.copyAll": "Copy all",
  "gen.copy": "Copy",
  "gen.noTarget": "Select at least one target tool.",
  "gen.pasteHint": "Paste into your terminal to install. Scope: {scope} · Multiple lines run in order.",

  "settings.title": "⚙️ Settings",
  "settings.desc": "Register the LLM endpoint and key used for AI search. Keys are stored encrypted (AES-256-GCM) on the server and never sent back to the browser. Without one, Chrome built-in AI is used.",
  "settings.loading": "Checking…",
  "settings.loginTab": "Sign in",
  "settings.signupTab": "Sign up",
  "settings.username": "Username (3–20 letters/digits)",
  "settings.password": "Password (8+ characters)",
  "settings.loginBtn": "Sign in",
  "settings.signupBtn": "Sign up",
  "settings.loggedIn": "🔐 Signed in as {name}",
  "settings.logout": "Sign out",
  "settings.llmTitle": "✨ LLM for AI search (OpenAI-compatible)",
  "settings.llmDesc": "Register any OpenAI-compatible API (OpenAI, OpenRouter, Together, LM Studio…) for faster AI search than Chrome built-in AI.",
  "settings.llmSaved": "Registered:",
  "settings.llmUrl": "Endpoint URL (https://api.openai.com/v1)",
  "settings.llmModel": "Model name (gpt-4o-mini, …)",
  "settings.llmKey": "API key (sk-...)",
  "settings.llmKeyExisting": "API key ({masked} — fill in only to change)",
  "settings.saveLlm": "Save LLM settings",
  "settings.deleteLlm": "Delete saved LLM",
  "settings.deletedLlm": "✓ Deleted your saved LLM configuration.",
  "settings.saved": "✓ Saved — AI search now uses your LLM.",
  "settings.note": "Note: without a registered key, AI search falls back to Chrome built-in AI (local). Regular search (including Korean synonyms) always works without signing in.",

  "footer": "Skillbrew — open source AI agent skill package manager",
  "back": "← Back to registry",
};

const ja: Dict = {
  ...en, // 기본값 영어, 아래에서 오버라이드
  "nav.settings": "⚙️ 設定",
  "nav.login": "🔑 ログイン",
  "nav.logout": "ログアウト",
  "nav.theme": "テーマ",

  "hero.title": "AIエージェントスキル パッケージマネージャー",
  "hero.subtitle": "Claude Code、Codex、Cursor などで使える {count} 件のスキルを検索し、原文と出典を確認できます。",
  "hero.synced": "最終同期: {date} · 本日更新 {count}件",
  "search.updatedToday": "本日更新 ({count})",
  "badge.updatedToday": "本日更新",
  "search.official": "公式 ({count})",
  "search.featured": "人気・注目 ({count})",
  "badge.official": "公式",
  "badge.featured": "人気",

  "stats.skills": "全パッケージ",
  "stats.skills.tip": "検証済みの GitHub ソースから自動収集したスキル・エージェント・ルール・コマンド・Hook・MCP の合計数です。",
  "stats.korean": "日本語サマリー",
  "stats.korean.tip": "現在選択中の言語（日本語）で説明が表示されるパッケージ数です。",
  "stats.categories": "カテゴリ",
  "stats.categories.tip": "スキルに付けられたタグの主題数です。セキュリティ、テスト、デザイン、データ、科学など。",
  "stats.sources": "検証済みソース",
  "stats.sources.tip": "収集元の GitHub ソース数です。Awesome リストと公式リポジトリのみを登録し、毎日自動同期します。",
  "stats.targets": "インストール可能ツール",
  "stats.targets.tip": "claude, cursor, windsurf, codex, antigravity, gemini, copilot, opencode, cline, roo, kiro, pi, hermes, harness — 各ツールの標準パスに自動インストールされます。",
  "stats.price": "利用料金",
  "stats.price.value": "無料",
  "stats.price.tip": "オープンソースプロジェクトです。すべての機能が無料で、レジストリは毎日自動更新されます。",

  "disclaimer": "⚠️ このレジストリのスキルはコミュニティおよび第三者によるものであり、Skillbrew は元リポジトリのファイルをそのまま配信します。インストール前に必ず GitHub で原文 (SKILL.md) をご確認ください。スキルの選択・インストール・使用に伴う責任はユーザー本人にあります。",
  "banner.title": "🤖 AI エージェント用户は — メタスキルをインストール",
  "banner.desc": "このスキルをエージェントに渡すと、リクエストだけで search → info → 承認 → add のワークフローを自律的に実行します。",
  "banner.cta": "メタスキルガイド →",

  "search.placeholder": "{count} 個のスキルを検索…（例: security, debug, test）",
  "search.all": "すべて",
  "search.results": "{count} 件",
  "search.showing": "{shown} 件表示中",
  "search.selected": "{count} 件選択中",
  "search.aiActive": "✨ AI キーワード {count} 個を適用中",
  "search.loadMore": "もっと見る（残り {count} 件）",
  "search.noResults": "「{query}」に一致するスキルがありません。",
  "search.card.github": "GitHub で原文 ↗",
  "search.card.copy": "npx コピー",
  "search.card.copied": "コピー済み ✓",
  "card.select": "選択",
  "card.deselect": "選択解除",

  "ai.title": "AI 検索",
  "ai.subtitle": "（登録した LLM → なければ Chrome 内蔵 AI）",
  "ai.checking": "AI の状態を確認中…",
  "ai.search": "AI 検索",
  "ai.processing": "AI 処理中…",
  "ai.placeholder": "例: PDF を扱うスキルを探して / コードレビュー用のエージェント",
  "ai.keywords": "AI が抽出したキーワード — 次のいずれかに一致するスキルを表示します:",
  "ai.clear": "✕ キーワードをクリア",
  "ai.badge.llm": "🟢 登録済み LLM 使用中 · {model}",
  "ai.badge.chrome": "🔵 Chrome 内蔵 AI 使用中",
  "ai.badge.none": "🟡 Chrome 内蔵 AI は利用不可",
  "ai.register": "個人用 LLM を登録 →",
  "ai.notChrome": "⚠️ このブラウザでは Chrome 内蔵 AI を使えません。⚙️ 設定で個人用 LLM を登録すれば、どのブラウザでも AI 検索が使えます。",
  "ai.oldChrome": "⚠️ Chrome のバージョンが古いです（138+ が必要）。アップデートするか ⚙️ 設定で LLM を登録してください。",
  "ai.flagOff": "⚠️ Chrome 内蔵 AI が設定で無効になっています:",
  "ai.flagOff1": "→ Enabled",
  "ai.flagOff2": "→ Enabled BypassPerfRequirement",
  "ai.flagOff3": "Relaunch 後に戻る",
  "ai.flagOffAlt": "または ⚙️ 設定で個人用 LLM を登録すればこの作業は不要です。",
  "ai.downloadable": "API は有効ですが AI モデルのダウンロードが必要です: chrome://components → \"Optimization Guide On Device Model\" → ダウンロード",
  "ai.downloading": "⏳ AI モデルをダウンロード中です。",
  "ai.insecure": "⚠️ 内蔵 AI は安全な接続（https または localhost）でのみ動作します。",
  "ai.retry": "再確認",
  "ai.copyAddr": "URL をコピー",
  "ai.errorParse": "AI の応答を解析できませんでした。もう一度お試しください。",
  "ai.needLogin": "登録した LLMを使うにはログイン後 ⚙️ 設定で登録してください。現在は Chrome 内蔵 AI を使用します。",

  "modal.close": "閉じる",
  "modal.translated": "🇰🇷 レジストリにあらかじめ翻訳された要約です。英語の原文は GitHub で確認できます。",
  "modal.installHint": "他のツールやグローバルインストールは、カードを ✓ で選択して ⚡ インストールコマンド生成を使ってください。",
  "modal.github": "GitHub で SKILL.md を見る ↗",
  "modal.responsibility": "インストール前に原文をご確認ください。インストールと使用に伴う責任はユーザー本人にあります。",

  "gen.title": "インストールコマンドを生成",
  "gen.selected": "{count} 件選択",
  "gen.target": "ターゲットツール",
  "gen.targetHint": "（複数選択可 — ターゲットごとにコマンドを生成）",
  "gen.scope": "インストール範囲",
  "gen.project": "📁 このプロジェクトのみ",
  "gen.global": "🌐 グローバル（全プロジェクト）",
  "gen.scopeProject": "現在のプロジェクトルートの標準パスにインストールされます。",
  "gen.scopeGlobal": "ホームディレクトリの標準パスにインストールされます。",
  "gen.customDir": "custom ベースディレクトリ",
  "gen.customDirGlobal": "（グローバルの場合は絶対パス）",
  "gen.customDirInvalid": "安全でないか無効なディレクトリパスです。親ディレクトリ参照（..）、シェル記号、機密ディレクトリ（.ssh、.aws など）は使用できません。",
  "gen.forceWarn": "⚠️ {count} 個のスキルがこのターゲットを公式サポートしていません。互換性を確認してからインストールしてください。",
  "gen.generated": "生成されたコマンド",
  "gen.targetCount": "{count} ターゲット",
  "gen.copyAll": "すべてコピー",
  "gen.copy": "コピー",
  "gen.noTarget": "ターゲットツールを1つ以上選択してください。",
  "gen.pasteHint": "コマンドをターミナルに貼り付けてインストールします。範囲: {scope} · 複数行も順に実行されます。",

  "settings.title": "⚙️ 設定",
  "settings.desc": "AI 検索に使う LLM エンドポイントとキーを登録してください。キーはサーバーで暗号化（AES-256-GCM）保存され、ブラウザには再送信されません。未設定の場合は Chrome 内蔵 AI を使用します。",
  "settings.loading": "確認中…",
  "settings.loginTab": "ログイン",
  "settings.signupTab": "新規登録",
  "settings.username": "ユーザー名（3〜20文字 英数字）",
  "settings.password": "パスワード（8文字以上）",
  "settings.loginBtn": "ログイン",
  "settings.signupBtn": "新規登録",
  "settings.loggedIn": "🔐 {name} としてログイン中",
  "settings.logout": "ログアウト",
  "settings.llmTitle": "✨ AI 検索用 LLM（OpenAI 互換）",
  "settings.llmDesc": "OpenAI、OpenRouter、Together、LM Studio など OpenAI 互換 API を登録すると、Chrome 内蔵 AI より高速な AI 検索が使えます。",
  "settings.llmSaved": "登録済み:",
  "settings.llmUrl": "エンドポイント URL (https://api.openai.com/v1)",
  "settings.llmModel": "モデル名 (gpt-4o-mini など)",
  "settings.llmKey": "API キー (sk-...)",
  "settings.llmKeyExisting": "API キー（{masked} — 変更時のみ入力）",
  "settings.saveLlm": "LLM 設定を保存",
  "settings.deleteLlm": "登録済み LLM を削除",
  "settings.deletedLlm": "✓ 登録済み LLM 設定を削除しました。",
  "settings.saved": "✓ 保存しました — AI 検索が登録した LLMを使用します。",
  "settings.note": "注: キーがない場合、AI 検索は Chrome 内蔵 AI（ローカル処理）で動作します。通常検索（韓国語同義語を含む）はログインなしでも常に使えます。",

  "footer": "Skillbrew — オープンソース AI エージェントスキル パッケージマネージャー",
  "back": "← レジストリに戻る",
};

const zh: Dict = {
  ...en,
  "nav.settings": "⚙️ 设置",
  "nav.login": "🔑 登录",
  "nav.logout": "退出登录",
  "nav.theme": "主题",

  "hero.title": "AI 智能体技能包管理器",
  "hero.subtitle": "搜索适用于 Claude Code、Codex、Cursor 等工具的 {count} 个技能，查看原文和来源。",
  "hero.synced": "最近同步: {date} · 今日更新 {count}个",
  "search.updatedToday": "今日更新 ({count})",
  "badge.updatedToday": "今日更新",
  "search.official": "官方 ({count})",
  "search.featured": "热门·推荐 ({count})",
  "badge.official": "官方",
  "badge.featured": "热门",

  "stats.skills": "全部软件包",
  "stats.skills.tip": "从经过验证的 GitHub 来源自动收集的技能、智能体、规则、命令、Hook 和 MCP 总数。",
  "stats.korean": "中文摘要",
  "stats.korean.tip": "当前所选语言（中文）下已提供说明的软件包数量。",
  "stats.categories": "分类",
  "stats.categories.tip": "技能标签所涵盖的主题数量：安全、测试、设计、数据、科学等。可在搜索框下方的芯片中筛选。",
  "stats.sources": "已验证来源",
  "stats.sources.tip": "收集技能的 GitHub 来源数量。仅登记 awesome 列表和官方仓库（Anthropic、NVIDIA 等），每天自动同步。",
  "stats.targets": "可安装工具",
  "stats.targets.tip": "claude、cursor、windsurf、codex、antigravity、gemini、copilot、opencode、cline、roo、kiro、pi、hermes、harness — 自动安装到各工具的标准路径。选择卡片后可生成安装命令。",
  "stats.price": "使用费用",
  "stats.price.value": "免费",
  "stats.price.tip": "开源项目，所有功能免费。注册表每天自动更新。",

  "disclaimer": "⚠️ 本注册表中的技能由社区和第三方编写，Skillbrew 仅原样转发原始仓库的文件。安装前请务必在 GitHub 查看原文（SKILL.md）——选择、安装和使用技能的责任由用户本人承担。",
  "banner.title": "🤖 如果你在使用 AI 智能体 — 请安装元技能",
  "banner.desc": "把这个技能交给你的智能体，它就能仅凭一句请求自动完成 search → info → 批准 → add 流程。",
  "banner.cta": "元技能指南 →",

  "search.placeholder": "搜索 {count} 个技能…（例如 security、debug、test）",
  "search.all": "全部",
  "search.results": "{count} 个结果",
  "search.showing": "显示中 {shown} 个",
  "search.selected": "已选 {count} 个",
  "search.aiActive": "✨ 已应用 {count} 个 AI 关键词",
  "search.loadMore": "加载更多（剩余 {count} 个）",
  "search.noResults": "没有匹配“{query}”的技能。",
  "search.card.github": "在 GitHub 查看 ↗",
  "search.card.copy": "复制 npx",
  "search.card.copied": "已复制 ✓",
  "card.select": "选择",
  "card.deselect": "取消选择",

  "ai.title": "AI 搜索",
  "ai.subtitle": "（你注册的 LLM → 否则使用 Chrome 内置 AI）",
  "ai.checking": "正在检查 AI 状态…",
  "ai.search": "AI 搜索",
  "ai.processing": "AI 处理中…",
  "ai.placeholder": "例如：找处理 PDF 的技能 / 用于代码审查的智能体",
  "ai.keywords": "AI 提取的关键词 — 显示匹配其中任意一个的技能：",
  "ai.clear": "✕ 清除关键词",
  "ai.badge.llm": "🟢 正在使用已注册的 LLM · {model}",
  "ai.badge.chrome": "🔵 正在使用 Chrome 内置 AI",
  "ai.badge.none": "🟡 Chrome 内置 AI 不可用",
  "ai.register": "注册个人 LLM →",
  "ai.notChrome": "⚠️ 当前浏览器无法使用 Chrome 内置 AI。在 ⚙️ 设置中注册个人 LLM 后，任何浏览器都可以使用 AI 搜索。",
  "ai.oldChrome": "⚠️ Chrome 版本过低（需要 138+）。请更新，或在 ⚙️ 设置中注册 LLM。",
  "ai.flagOff": "⚠️ Chrome 内置 AI 在设置中已关闭：",
  "ai.flagOff1": "→ Enabled",
  "ai.flagOff2": "→ Enabled BypassPerfRequirement",
  "ai.flagOff3": "重启后返回",
  "ai.flagOffAlt": "或在 ⚙️ 设置中注册个人 LLM，即可跳过这些步骤。",
  "ai.downloadable": "API 已开启，但需要下载 AI 模型：chrome://components → “Optimization Guide On Device Model” → 下载",
  "ai.downloading": "⏳ 正在下载 AI 模型。",
  "ai.insecure": "⚠️ 内置 AI 仅在安全连接（https 或 localhost）下工作。",
  "ai.retry": "重新检查",
  "ai.copyAddr": "复制链接",
  "ai.errorParse": "无法解析 AI 响应，请重试。",
  "ai.needLogin": "要使用已注册的 LLM，请登录后在 ⚙️ 设置中注册。当前使用 Chrome 内置 AI。",

  "modal.close": "关闭",
  "modal.translated": "🇰🇷 注册表中预先翻译的摘要。英文原文请在 GitHub 查看。",
  "modal.installHint": "如需其他工具或全局安装，请用 ✓ 勾选卡片后使用 ⚡ 生成安装命令。",
  "modal.github": "在 GitHub 查看 SKILL.md ↗",
  "modal.responsibility": "安装前请查看原文。安装与使用责任由用户本人承担。",

  "gen.title": "生成安装命令",
  "gen.selected": "已选 {count} 个",
  "gen.target": "目标工具",
  "gen.targetHint": "（可多选 — 每个目标生成一条命令）",
  "gen.scope": "安装范围",
  "gen.project": "📁 仅此项目",
  "gen.global": "🌐 全局（所有项目）",
  "gen.scopeProject": "安装到当前项目根目录的标准路径。",
  "gen.scopeGlobal": "安装到主目录的标准路径。",
  "gen.customDir": "custom 基准目录",
  "gen.customDirGlobal": "（全局安装需绝对路径）",
  "gen.customDirInvalid": "目录路径无效或不安全。不允许使用父目录跳转（..）、Shell 字符以及敏感目录（如 .ssh、.aws 等）。",
  "gen.forceWarn": "⚠️ {count} 个技能未官方支持此目标，请确认兼容性后再安装。",
  "gen.generated": "生成的命令",
  "gen.targetCount": "{count} 个目标",
  "gen.copyAll": "全部复制",
  "gen.copy": "复制",
  "gen.noTarget": "请至少选择一个目标工具。",
  "gen.pasteHint": "将命令粘贴到终端即可安装。范围：{scope} · 多行会按顺序执行。",

  "settings.title": "⚙️ 设置",
  "settings.desc": "注册用于 AI 搜索的 LLM 端点和密钥。密钥在服务器上加密存储（AES-256-GCM），不会回传到浏览器。未注册时使用 Chrome 内置 AI。",
  "settings.loading": "检查中…",
  "settings.loginTab": "登录",
  "settings.signupTab": "注册",
  "settings.username": "用户名（3–20 位字母/数字）",
  "settings.password": "密码（8 位以上）",
  "settings.loginBtn": "登录",
  "settings.signupBtn": "注册",
  "settings.loggedIn": "🔐 已登录为 {name}",
  "settings.logout": "退出登录",
  "settings.llmTitle": "✨ AI 搜索用 LLM（OpenAI 兼容）",
  "settings.llmDesc": "注册任何 OpenAI 兼容 API（OpenAI、OpenRouter、Together、LM Studio 等），即可获得比 Chrome 内置 AI 更快的 AI 搜索。",
  "settings.llmSaved": "已注册：",
  "settings.llmUrl": "端点 URL (https://api.openai.com/v1)",
  "settings.llmModel": "模型名 (gpt-4o-mini 等)",
  "settings.llmKey": "API 密钥 (sk-...)",
  "settings.llmKeyExisting": "API 密钥（{masked} — 仅修改时填写）",
  "settings.saveLlm": "保存 LLM 设置",
  "settings.deleteLlm": "删除已注册 LLM",
  "settings.deletedLlm": "✓ 已删除保存的 LLM 配置。",
  "settings.saved": "✓ 已保存 — AI 搜索将使用你注册的 LLM。",
  "settings.note": "注意：没有注册密钥时，AI 搜索回退到 Chrome 内置 AI（本地处理）。普通搜索（含韩语同义词）无需登录即可使用。",

  "footer": "Skillbrew — 开源 AI 智能体技能包管理器",
  "back": "← 返回注册表",
};

export const DICTS: Record<Locale, Dict> = { ko, en, ja, zh };

/** {count} 같은 플레이스홀더 치환 */
export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`));
}

interface I18nValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nValue | null>(null);
const STORAGE_KEY = "skpm-locale";

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("ko");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as Locale | null;
      if (saved && LOCALES.includes(saved)) setLocaleState(saved);
      else {
        // 브라우저 언어 기반 자동 감지
        const nav = navigator.language.toLowerCase();
        const match = LOCALES.find((l) => nav.startsWith(l));
        if (match) setLocaleState(match);
      }
    } catch {
      // localStorage 불가 환경 — 기본 ko
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  function setLocale(l: Locale) {
    setLocaleState(l);
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      // 무시
    }
  }

  function t(key: string, vars?: Record<string, string | number>): string {
    const dict = DICTS[locale] ?? DICTS.ko;
    return interpolate(dict[key] ?? DICTS.ko[key] ?? DICTS.en[key] ?? key, vars);
  }

  return (
    <I18nContext.Provider value={{ locale, setLocale, t }}>{children}</I18nContext.Provider>
  );
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}
