/**
 * notifications.ts — 보안 알림 전송 (Slack / Discord 웹훅 자동 감지)
 *
 * - hooks.slack.com → Slack Block Kit 형식 (scripts/notify-slack.mjs와 동일 채널 스타일)
 * - discord.com/api/webhooks → Discord embed 형식
 * - 그 외 URL → {"text": ...} 범용 폼 (로컬 테스트 등)
 *
 * SLACK_WEBHOOK_URL / SECURITY_WEBHOOK_URL 어느 쪽이든 수용한다.
 */

export type SecuritySeverity = "critical" | "high" | "medium";

export interface SecurityAlert {
  /** 알림 발생 지점 (REPORT | AUTO_SCAN | BUILD_PIPELINE) */
  source: string;
  severity: SecuritySeverity;
  title: string;
  description: string;
  details?: Array<{ name: string; value: string }>;
}

const SEVERITY_COLOR: Record<SecuritySeverity, number> = {
  critical: 0xff0000,
  high: 0xffa500,
  medium: 0xffff00,
};

function slackBlocks(alert: SecurityAlert) {
  const blocks: unknown[] = [
    {
      type: "header",
      text: { type: "plain_text", text: `🛡️ [${alert.source}] ${alert.title}`.slice(0, 150) },
    },
    { type: "section", text: { type: "mrkdwn", text: alert.description.slice(0, 2900) } },
  ];
  if (alert.details?.length) {
    blocks.push({
      type: "section",
      fields: alert.details.slice(0, 10).map(d => ({
        type: "mrkdwn",
        text: `*${d.name}*\n${d.value.slice(0, 100)}`,
      })),
    });
  }
  return blocks;
}

/** 웹훅 URL 형식에 맞는 페이로드를 만든다 (순수 함수 — 테스트 용이) */
export function buildSecurityPayload(alert: SecurityAlert): Record<string, unknown> {
  if (alert.details?.length) {
    return {
      username: "Skillbrew Security Monitor",
      embeds: [{
        title: `🛡️ [${alert.source}] ${alert.title}`.slice(0, 250),
        description: alert.description.slice(0, 3900),
        color: SEVERITY_COLOR[alert.severity],
        fields: alert.details.slice(0, 10).map(d => ({
          name: d.name.slice(0, 200),
          value: d.value.slice(0, 900),
          inline: true,
        })),
        timestamp: new Date().toISOString(),
      }],
    };
  }
  return {
    username: "Skillbrew Security Monitor",
    embeds: [{
      title: `🛡️ [${alert.source}] ${alert.title}`.slice(0, 250),
      description: alert.description.slice(0, 3900),
      color: SEVERITY_COLOR[alert.severity],
      timestamp: new Date().toISOString(),
    }],
  };
}

/** URL이 Slack(Workflows/Incoming)인지 판별 */
export function isSlackWebhook(url: string): boolean {
  return /hooks\.slack\.com/.test(url);
}

/** 실제 전송. 실패해도 throw 하지 않는다 (알림 실패가 본 기능을 막지 않도록) */
export async function sendSecurityAlert(
  webhookUrl: string | undefined,
  alert: SecurityAlert
): Promise<boolean> {
  const url = (webhookUrl ?? "").trim();
  if (!url) {
    console.warn("알림용 웹훅 URL(SLACK_WEBHOOK_URL 또는 SECURITY_WEBHOOK_URL)이 설정되지 않아 알림을 건너뜁니다.");
    return false;
  }

  const payload = isSlackWebhook(url)
    ? {
        text: `🛡️ [${alert.source}] ${alert.title} — ${alert.description}`,
        blocks: slackBlocks(alert),
      }
    : buildSecurityPayload(alert);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      console.error(`보안 알림 전송 실패: HTTP ${res.status} ${await res.text().catch(() => "")}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error("보안 알림 전송 중 에러:", err);
    return false;
  }
}

/** 환경변수에서 웹훅 URL을 찾는다 (SECURITY_WEBHOOK_URL 우선, 없으면 SLACK_WEBHOOK_URL) */
export function securityWebhookFromEnv(env: Record<string, string | undefined> = process.env): string | undefined {
  return env.SECURITY_WEBHOOK_URL || env.SLACK_WEBHOOK_URL || undefined;
}
