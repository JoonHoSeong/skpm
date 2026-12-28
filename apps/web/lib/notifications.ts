/**
 * notifications.ts — 보안 알림 유틸리티 (웹 앱용)
 *
 * 실제 페이로드 생성/전송은 @skillbrew/registry/notifications의 공용 구현을 사용한다.
 * Slack(hooks.slack.com)은 Block Kit, Discord는 embed 형식으로 자동 분기된다.
 */
import { sendSecurityAlert as sendAlert, securityWebhookFromEnv, type SecuritySeverity } from "@skillbrew/registry/notifications";

export interface SecurityAlert {
  type: "REPORT" | "AUTO_SCAN" | "DEPLOY_BLOCK";
  severity: SecuritySeverity;
  title: string;
  description: string;
  packageKey?: string;
  details?: Record<string, unknown>;
}

export async function notifySecurity(alert: SecurityAlert) {
  return sendAlert(securityWebhookFromEnv(), {
    source: alert.type,
    severity: alert.severity,
    title: alert.title,
    description: alert.description,
    details: [
      ...(alert.packageKey ? [{ name: "Package", value: `\`${alert.packageKey}\`` }] : []),
      ...Object.entries(alert.details ?? {}).map(([k, v]) => ({
        name: k,
        value: typeof v === "object" ? JSON.stringify(v) : String(v),
      })),
    ],
  });
}

/** 하위 호환 별칭 (기존 호출부 유지) */
export const sendSecurityAlert = notifySecurity;
