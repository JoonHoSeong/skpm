"use client";

import { installCli, registerMetaSkill } from "@/lib/commands";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";

const texts = {
  ko: {
    install: "CLI 설치",
    method: "npm으로 CLI를 한 번 전역 설치하세요. 전역 설치 없이 실행하려면 npx를 선택하세요. 아래 --global은 메타 스킬의 등록 범위만 정합니다.",
    title: "Skillbrew CLI와 메타 스킬 설치 가이드",
    intro: "Skillbrew CLI는 터미널에서 AI 스킬을 검색하고 설치하는 도구입니다. 메타 스킬은 Claude Code, Codex, Cursor 같은 코딩 에이전트가 이 도구를 사용하는 방법을 담은 SKILL.md 파일입니다. 등록 후에는 채팅에서 스킬 추천과 설치를 요청할 수 있습니다.",
    setup: "에이전트 선택 및 등록",
    hint: "Node.js와 npm이 설치된 환경에서 프로젝트 루트의 터미널을 열고 실행하세요. 모든 프로젝트에서 쓰려면 --global을 추가하세요. Hermes는 전역 등록만 지원합니다.",
    auto: "자동 감지",
    verify: "등록 확인",
    check: "진단 결과에서 에이전트와 Skillbrew 등록 상태를 확인하세요. 인식되지 않으면 에이전트 세션을 다시 시작하세요.",
    try: "에이전트 채팅에서 요청하기",
    prompt: "Skillbrew로 이 프로젝트에 맞는 스킬 3개를 찾아 출처와 장단점을 비교해 줘. 설치 전에 내 확인을 받아 줘.",
    update: "메타 스킬 갱신",
    warning: "기존 메타 스킬 파일을 덮어씁니다. 직접 수정한 내용은 먼저 백업하고 처음 등록한 범위를 유지하세요.",
    error: "직접 선택해 복사하세요",
  },
  en: {
    install: "Install the CLI",
    method: "Install the CLI globally once with npm, or select npx to skip installation. The --global option below controls where the meta skill is registered.",
    title: "Meta skill guide",
    intro: "Register the meta skill once to ask your coding agent to find and install skills in plain language.",
    setup: "Choose your agent and register",
    hint: "Run this in your project root with Node.js and npm installed. Add --global for all projects. Hermes requires global registration.",
    auto: "Auto-detect",
    verify: "Verify registration",
    check: "Check the agent and Skillbrew status in the report. Restart your agent session if the skill is missing.",
    try: "Ask in your agent chat",
    prompt: "Use Skillbrew to find three skills for this project. Compare sources and trade-offs. Ask before installing.",
    update: "Update the meta skill",
    warning: "This overwrites the existing meta skill file. Back up edits first and use the original installation scope.",
    error: "Select and copy manually",
  },
  ja: {
    install: "CLI のインストール",
    method: "npm で CLI を一度グローバルにインストールします。省略する場合は npx を選択してください。下の --global はメタスキルの登録範囲を指定します。",
    title: "メタスキルガイド",
    intro: "メタスキルを一度登録すると、普段の言葉でエージェントにスキルの検索やインストールを依頼できます。",
    setup: "エージェントを選んで登録",
    hint: "Node.js と npm を用意し、プロジェクトのルートで実行します。全プロジェクトで使う場合は --global を追加します。Hermes はグローバル登録専用です。",
    auto: "自動検出",
    verify: "登録を確認",
    check: "診断結果でエージェントと Skillbrew の登録状態を確認します。認識されない場合はセッションを再起動してください。",
    try: "チャットで依頼",
    prompt: "Skillbrew でこのプロジェクトに合うスキルを3つ探し、出典と長所・短所を比較してください。インストール前に確認してください。",
    update: "メタスキルを更新",
    warning: "既存ファイルを上書きします。変更をバックアップし、登録時と同じ範囲を指定してください。",
    error: "手動でコピーしてください",
  },
  zh: {
    install: "安装 CLI",
    method: "用 npm 全局安装一次 CLI，或选择 npx 跳过全局安装。下方的 --global 只控制元技能的注册范围。",
    title: "元技能指南",
    intro: "注册一次元技能，就可以用自然语言让编程助手搜索和安装技能。",
    setup: "选择并注册助手",
    hint: "安装 Node.js 和 npm 后，在项目根目录执行命令。要在所有项目中使用，请添加 --global。Hermes 仅支持全局注册。",
    auto: "自动检测",
    verify: "确认注册",
    check: "在诊断结果中检查助手和 Skillbrew 的注册状态。若未识别，请重启助手会话。",
    try: "在助手对话中提问",
    prompt: "用 Skillbrew 查找适合本项目的三个技能，比较来源和优缺点。安装前请先征得我的同意。",
    update: "更新元技能",
    warning: "此操作会覆盖现有元技能文件。请先备份修改，并使用原注册范围。",
    error: "请手动选择并复制",
  },
};

const agents = ["codex", "claude", "cursor", "windsurf", "antigravity", "gemini", "copilot", "opencode", "cline", "roo", "kiro", "pi", "hermes", "qwen", "openclaw"];

export default function Guide() {
  const { locale, t } = useI18n();
  const d = texts[locale];
  const [agent, setAgent] = useState("");
  const [feedback, setFeedback] = useState({ text: "", ok: false });
  const [globalScope, setGlobalScope] = useState(false);
  const scope = globalScope || agent === "hermes" ? " --global" : "";
  const [useNpx, setUseNpx] = useState(false);
  const cli = useNpx ? "npx @skillbrew/cli" : "skillbrew";
  const init = (useNpx ? cli + " init" : registerMetaSkill) + (agent ? " --target " + agent : "") + scope;
  const steps = [
    [d.install, d.method, useNpx ? "" : installCli],
    [d.setup, d.hint, init],
    [d.verify, d.check, cli + " doctor"],
    [d.try, "", d.prompt],
    [d.update, d.warning, init + " --force"],
  ];

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ text, ok: true });
    } catch {
      setFeedback({ text, ok: false });
    }
  }

  return (
    <article className="mx-auto max-w-3xl pt-10">
      <h1 className="text-3xl font-bold tracking-tight">{d.title}</h1>
      <p className="mt-3 mb-8 leading-7">{d.intro}</p>
      {steps.map(([title, hint, text], i) => (
        <section key={title} className="border-t border-zinc-200 py-6 dark:border-zinc-800">
          <h2 className="text-lg font-semibold">
            <span className="mono mr-3 text-blue-600 dark:text-blue-400">0{i + 1}</span>{title}
          </h2>
          {hint && <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300">{hint}</p>}
          {i === 0 && (
            <div className="mt-4 flex gap-4">
              {["npm", "npx"].map(method => (
                <label key={method} className="mono text-sm">
                  <input type="radio" name="method" checked={method === (useNpx ? "npx" : "npm")}
                    onChange={() => setUseNpx(method === "npx")} /> {method}
                </label>
              ))}
            </div>
          )}
          {i === 1 && (
            <div className="flex items-baseline gap-4">
            <select aria-label={title} value={agent} onChange={e => setAgent(e.target.value)}
              className="mt-4 rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900">
              <option value="">{d.auto}</option>
              {agents.map(name => <option key={name}>{name}</option>)}
            </select>
            <label className="mono text-sm">
              <input type="checkbox" checked={Boolean(scope)} disabled={agent === "hermes"} onChange={e => setGlobalScope(e.target.checked)} /> --global
            </label>
            </div>
          )}
          {text && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-zinc-900 p-4 text-sm text-white">
            <code className="min-w-0 flex-1 basis-56 break-words leading-6">{text}</code>
            <button onClick={() => copy(text)} aria-live="polite"
              className="rounded bg-blue-600 px-3 py-1.5 text-xs hover:bg-blue-700">
              {feedback.text !== text ? t("gen.copy") : feedback.ok ? t("search.card.copied") : d.error}
            </button>
          </div>}
        </section>
      ))}
    </article>
  );
}
