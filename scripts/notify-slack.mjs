import { existsSync, readFileSync } from "node:fs";

function readArg(flag, fallback = "") {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] !== undefined ? process.argv[idx + 1] : fallback;
}

const webhookUrl = (process.env.SLACK_WEBHOOK_URL ?? "").trim();
if (!webhookUrl) {
  console.log("SLACK_WEBHOOK_URL not set; skipping Slack notification.");
  process.exit(0);
}

const title = readArg("--title", "Skillbrew 알림");
const status = readArg("--status", "success");
const deployStatus = readArg("--deploy-status", "");
const summaryFile = readArg("--summary-file", "");
const runUrl = readArg("--run-url", "");
const prUrl = readArg("--pr-url", "");
const siteUrl = readArg("--site-url", "https://skillbrew.slothprogrammer.cloud");

const statusEmoji = status === "success" ? "✅" : status === "cancelled" ? "⚪" : "❌";
const statusText = `${statusEmoji} ${status.toUpperCase()}`;

const deployLabels = {
  deployed: "🚀 배포 완료",
  "pr-created": "🔀 동기화 PR 생성됨",
  "no-changes": "➖ 변경 없음",
  "skipped-no-secret": "⏭️ 배포 스킵 (Cloudflare secret 미설정)",
  failed: "❌ 실패",
};
const deployText = deployLabels[deployStatus] ?? (deployStatus || "—");

const blocks = [
  {
    type: "header",
    text: {
      type: "plain_text",
      text: `${statusEmoji} ${title}`.slice(0, 150),
      emoji: true,
    },
  },
  {
    type: "section",
    fields: [
      { type: "mrkdwn", text: `*실행 상태*\n${statusText}` },
      { type: "mrkdwn", text: `*배포/후속 상태*\n${deployText}` },
    ],
  },
];

if (summaryFile && existsSync(summaryFile)) {
  const summary = readFileSync(summaryFile, "utf8").trim();
  if (summary) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: summary.slice(0, 2900),
      },
    });
  }
}

const links = [];
if (runUrl) links.push(`<${runUrl}|Actions 로그>`);
if (prUrl) links.push(`<${prUrl}|생성된 PR>`);
if (siteUrl) links.push(`<${siteUrl}|라이브 사이트>`);
if (links.length > 0) {
  blocks.push({
    type: "context",
    elements: [{ type: "mrkdwn", text: links.join("  ·  ") }],
  });
}

const res = await fetch(webhookUrl, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    text: `${statusEmoji} ${title} — ${status} / ${deployText}`,
    blocks,
  }),
});

if (!res.ok) {
  const body = await res.text().catch(() => "");
  console.error(`Slack notification failed: HTTP ${res.status} ${body}`);
  process.exit(1);
}

console.log("Slack notification sent.");
