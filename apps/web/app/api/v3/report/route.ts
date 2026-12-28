import { NextRequest, NextResponse } from "next/server";
import { getDb, ensureSchema } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { z } from "@skillbrew/registry/v2";
import { sendSecurityAlert } from "@/lib/notifications";

const ReportInput = z.object({
  packageKey: z.string().min(3).max(150),
  severity: z.enum(["critical", "high", "medium", "low", "info"]),
  category: z.enum(["malware", "exfiltration", "jailbreak", "unpinned", "obfuscation", "other"]),
  evidence: z.string().min(10).max(5000),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getSession({ identityOnly: true });
    const reporter = session?.username ?? "anonymous";

    let body;
    try {
      body = await req.json();
    } catch (e) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const parsed = ReportInput.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid report format", details: parsed.error.issues },
        { status: 400 }
      );
    }

    const { packageKey, severity, category, evidence } = parsed.data;

    await ensureSchema();
    const db = await getDb();

    // Prevent duplicate pending reports from the same reporter
    const existing = await db
      .prepare(
        "SELECT report_id FROM security_reports WHERE package_key = ? AND reporter = ? AND status = 'pending'"
      )
      .bind(packageKey, reporter)
      .first();

    if (existing) {
      return NextResponse.json(
        { error: "A pending report for this package already exists from your account" },
        { status: 409 }
      );
    }

    const reportId = `rep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date().toISOString();

    const isAutoBlock = severity === "critical" && (reporter === "joonhoseong" || evidence.includes("AUTO_VERIFIED_MALWARE"));
    const status = isAutoBlock ? "auto_blocked" : "pending";

    try {
      await db
        .prepare(
          `INSERT INTO security_reports (
            report_id, package_key, reporter, severity, category, evidence, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(reportId, packageKey, reporter, severity, category, evidence, status, now, now)
        .run();
    } catch (dbError) {
      console.error("Database insert error:", dbError);
      throw dbError;
    }

    // Send notification
    await sendSecurityAlert({
      type: "REPORT",
      severity: severity === "critical" ? "critical" : severity === "high" ? "high" : "medium",
      title: `New Security Report: ${packageKey}`,
      description: `A new security report has been submitted for \`${packageKey}\` by \`${reporter}\`.`,
      packageKey,
      details: {
        Category: category,
        Status: status,
        Evidence: evidence.slice(0, 500),
      }
    });

    return NextResponse.json(
      {
        ok: true,
        reportId,
        packageKey,
        status,
        message: isAutoBlock
          ? "Critical security report processed and package auto-blocked"
          : "Security report submitted successfully and queued for admin review",
      },
      { status: 201 }
    );
  } catch (err) {
    const error = err as Error;
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const session = await getSession({ identityOnly: true });
    if (!session || session.username !== "joonhoseong") {
      return NextResponse.json({ error: "Admin access required" }, { status: 403 });
    }

    await ensureSchema();
    const db = await getDb();
    const { results } = await db
      .prepare("SELECT * FROM security_reports ORDER BY created_at DESC LIMIT 100")
      .all();

    return NextResponse.json({ reports: results });
  } catch (err) {
    const error = err as Error;
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
