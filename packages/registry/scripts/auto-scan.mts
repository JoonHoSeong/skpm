#!/usr/bin/env node
/**
 * auto-scan.mts — 자동 정기/디프 기반 보안 점검 및 제로데이 힐스리스틱 점검 파이프라인
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { scanManifestWithZeroDay } from "../src/security-extended.js";
import { isPinnedRevision } from "../src/security.js";
import { sendSecurityAlert, securityWebhookFromEnv } from "../src/notifications.js";

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const catalogPath = join(pkgRoot, "catalog.json");

/**
 * 보안 알림 전송 — Slack은 Block Kit, Discord는 embed로 자동 분기 (src/notifications.ts)
 */
async function sendAlert(title: string, description: string, severity: "critical" | "high" | "medium", details?: Record<string, unknown>) {
  await sendSecurityAlert(securityWebhookFromEnv(), {
    source: "AutoScan",
    severity,
    title,
    description,
    details: details ? Object.entries(details).map(([name, value]) => ({ name, value: String(value) })) : undefined,
  });
}

interface AutoScanSummary {
  scannedAt: string;
  totalItems: number;
  unpinnedCount: number;
  blockedCount: number;
  reviewCount: number;
  highRiskZeroDayCount: number;
  items: Array<{
    key: string;
    revision: string;
    verdict: string;
    riskScore: number;
    findingsCount: number;
  }>;
}

export async function runAutoScan(): Promise<AutoScanSummary> {
  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const scannedAt = new Date().toISOString();
  
  let unpinnedCount = 0;
  let blockedCount = 0;
  let reviewCount = 0;
  let highRiskZeroDayCount = 0;

  const itemsSummary: AutoScanSummary["items"] = [];

  for (const item of catalog.items) {
    const key = `${item.source}:${item.kind}:${item.id}`;
    const revision = item.sourceRevision ?? "";

    if (!isPinnedRevision(revision)) {
      unpinnedCount++;
    }

    // Mock/virtual file manifest for item description/content check
    const mockFiles: Record<string, string> = {
      "manifest.json": JSON.stringify(item),
      "README.md": item.description || "",
    };

    const scan = scanManifestWithZeroDay(mockFiles);
    
    if (scan.verdict === "blocked" || !isPinnedRevision(revision)) {
      blockedCount++;
    } else if (scan.verdict === "review") {
      reviewCount++;
    }

    if (scan.highestRiskScore >= 75) {
      highRiskZeroDayCount++;
    }

    itemsSummary.push({
      key,
      revision,
      verdict: !isPinnedRevision(revision) ? "blocked (unpinned)" : scan.verdict,
      riskScore: scan.highestRiskScore,
      findingsCount: scan.findings.length,
    });
  }

  const summary: AutoScanSummary = {
    scannedAt,
    totalItems: catalog.items.length,
    unpinnedCount,
    blockedCount,
    reviewCount,
    highRiskZeroDayCount,
    items: itemsSummary,
  };

  const runsDir = join(pkgRoot, "runs");
  mkdirSync(runsDir, { recursive: true });
  writeFileSync(join(runsDir, "auto-scan-latest.json"), JSON.stringify(summary, null, 2));

  console.log(`[AutoScan] Completed at ${scannedAt}`);
  console.log(`  Total: ${summary.totalItems}`);
  console.log(`  Unpinned: ${summary.unpinnedCount}`);
  console.log(`  Blocked: ${summary.blockedCount}`);
  console.log(`  Review: ${summary.reviewCount}`);
  console.log(`  High Zero-Day Risk: ${summary.highRiskZeroDayCount}`);

  // Send alert if critical issues found
  if (summary.blockedCount > 0 || summary.highRiskZeroDayCount > 0) {
    await sendAlert(
      "Security Scan Found Critical Issues",
      `The latest automated security scan identified **${summary.blockedCount} blocked items** and **${summary.highRiskZeroDayCount} high-risk zero-day threats** out of ${summary.totalItems} total items.`,
      "critical",
      {
        Blocked: summary.blockedCount,
        "High Risk": summary.highRiskZeroDayCount,
        Review: summary.reviewCount,
        Unpinned: summary.unpinnedCount,
      }
    );
  }

  return summary;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runAutoScan().catch(err => {
    console.error("AutoScan failed:", err);
    process.exit(1);
  });
}
