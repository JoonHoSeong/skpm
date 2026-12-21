import { existsSync, readFileSync } from "node:fs";

function readArg(flag, fallback = "") {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] !== undefined ? process.argv[idx + 1] : fallback;
}

export function buildNativeTableChunks(table, maxRows = 60, maxChars = 8500) {
  const headers = Array.isArray(table?.headers) ? table.headers.map((h) => String(h ?? "")) : [];
  const rows = Array.isArray(table?.rows) ? table.rows : [];
  if (headers.length === 0 || rows.length === 0) return [];

  const headerChars = headers.reduce((sum, h) => sum + h.length, 0);
  const chunks = [];
  let bucket = [];
  let bucketChars = headerChars;

  for (const row of rows) {
    const cells = headers.map((_, i) => String(row[i] ?? "").trim() || "—");
    const rowChars = cells.reduce((sum, c) => sum + c.length, 0);
    if (bucket.length > 0 && (bucket.length >= maxRows || bucketChars + rowChars > maxChars)) {
      chunks.push(bucket);
      bucket = [];
      bucketChars = headerChars;
    }
    bucket.push(cells);
    bucketChars += rowChars;
  }
  if (bucket.length > 0) chunks.push(bucket);

  const totalParts = chunks.length;
  return chunks.map((dataRows, idx) => ({
    title: totalParts > 1 ? `${table.title} (${idx + 1}/${totalParts})` : table.title,
    block: {
      type: "table",
      column_settings: [
        { align: "center", is_wrapped: false },
        { align: "left", is_wrapped: true },
        { align: "left", is_wrapped: true },
        { align: "left", is_wrapped: true },
      ],
      rows: [
        headers.map((text) => ({ type: "raw_text", text })),
        ...dataRows.map((cells) => cells.map((text) => ({ type: "raw_text", text }))),
      ],
    },
  }));
}

export function chunkLinesToBlocks(text, maxChars = 2800) {
  const blocks = [];
  const limit = maxChars - 10;
  let current = "";
  let inFence = false;
  let fenceHeader = [];
  let linesSinceOpen = 0;

  for (const rawLine of text.split("\n")) {
    const isFence = rawLine.trim() === "```";
    const line = rawLine.length > limit ? rawLine.slice(0, limit - 1) + "…" : rawLine;
    const candidate = current ? `${current}\n${line}` : line;

    if (candidate.length > limit && current) {
      if (inFence && !isFence) {
        blocks.push({ type: "section", text: { type: "mrkdwn", text: `${current}\n\`\`\`` } });
        current = ["```", ...fenceHeader, line].join("\n");
      } else {
        blocks.push({ type: "section", text: { type: "mrkdwn", text: current } });
        current = line;
      }
    } else {
      current = candidate;
    }

    if (isFence) {
      inFence = !inFence;
      if (inFence) {
        fenceHeader = [];
        linesSinceOpen = 0;
      }
    } else if (inFence) {
      linesSinceOpen += 1;
      if (linesSinceOpen <= 2) fenceHeader.push(line);
    }
  }
  if (current) {
    blocks.push({ type: "section", text: { type: "mrkdwn", text: current } });
  }
  return blocks;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const isMain = process.argv[1]?.endsWith("notify-slack.mjs");
if (isMain) {
  const webhookUrl = (process.env.SLACK_WEBHOOK_URL ?? "").trim();
  if (!webhookUrl) {
    console.log("SLACK_WEBHOOK_URL not set; skipping Slack notification.");
    process.exit(0);
  }

  const title = readArg("--title", "Skillbrew 알림");
  const status = readArg("--status", "success");
  const deployStatus = readArg("--deploy-status", "");
  const diffJsonFile = readArg("--diff-json", "");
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

  const headerBlocks = [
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

  const links = [];
  if (runUrl) links.push(`<${runUrl}|Actions 로그>`);
  if (prUrl) links.push(`<${prUrl}|생성된 PR>`);
  if (siteUrl) links.push(`<${siteUrl}|라이브 사이트>`);
  if (links.length > 0) {
    headerBlocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: links.join("  ·  ") }],
    });
  }

  const payloads = [];
  const fallbackText = `${statusEmoji} ${title} — ${status} / ${deployText}`;

  if (diffJsonFile && existsSync(diffJsonFile)) {
    const diffData = JSON.parse(readFileSync(diffJsonFile, "utf8"));
    const summaryText = (diffData.summaryLines ?? []).join("\n").trim();
    const firstBlocks = [...headerBlocks];
    if (summaryText) {
      firstBlocks.push({
        type: "section",
        text: { type: "mrkdwn", text: summaryText.slice(0, 2900) },
      });
    }

    const tableChunks = (diffData.tables ?? []).flatMap((t) => buildNativeTableChunks(t));
    if (tableChunks.length > 0) {
      firstBlocks.push({
        type: "section",
        text: { type: "mrkdwn", text: `*${tableChunks[0].title}*` },
      });
      firstBlocks.push(tableChunks[0].block);
      payloads.push({ text: fallbackText, blocks: firstBlocks });

      for (let i = 1; i < tableChunks.length; i++) {
        payloads.push({
          text: tableChunks[i].title,
          blocks: [
            {
              type: "section",
              text: { type: "mrkdwn", text: `*${tableChunks[i].title}*` },
            },
            tableChunks[i].block,
          ],
        });
      }
    } else {
      payloads.push({ text: fallbackText, blocks: firstBlocks });
    }
  } else {
    let summaryBlocks = [];
    if (summaryFile && existsSync(summaryFile)) {
      const summary = readFileSync(summaryFile, "utf8").trim();
      if (summary) {
        summaryBlocks = chunkLinesToBlocks(summary, 2800);
      }
    }

    const MAX_BLOCKS = 40;
    const firstCapacity = Math.max(1, MAX_BLOCKS - headerBlocks.length);
    payloads.push({
      text: fallbackText,
      blocks: [...headerBlocks, ...summaryBlocks.slice(0, firstCapacity)],
    });

    const remaining = summaryBlocks.slice(firstCapacity);
    const followChunkSize = MAX_BLOCKS - 1;
    const totalMessages = 1 + Math.ceil(remaining.length / followChunkSize);
    for (let i = 0; i < remaining.length; i += followChunkSize) {
      const part = 2 + Math.floor(i / followChunkSize);
      payloads.push({
        text: `${title} (계속 ${part}/${totalMessages})`,
        blocks: [
          {
            type: "context",
            elements: [{ type: "mrkdwn", text: `*(계속 ${part}/${totalMessages})*` }],
          },
          ...remaining.slice(i, i + followChunkSize),
        ],
      });
    }
  }

  for (let i = 0; i < payloads.length; i++) {
    if (i > 0) await sleep(350);
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payloads[i]),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(`Slack notification failed on part ${i + 1}/${payloads.length}: HTTP ${res.status} ${body}`);
      process.exit(1);
    }
  }

  console.log(`Slack notification sent (${payloads.length} message${payloads.length === 1 ? "" : "s"}).`);
}
