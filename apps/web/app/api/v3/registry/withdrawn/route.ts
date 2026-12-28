import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { Catalog } from "@/lib/catalog";

const PAGE_LIMIT = 200;
const MAX_LIMIT = 500;

function parseCursor(cursor: string | null): { offset: number; snapshotId: string } | null {
  if (!cursor) return null;
  try {
    const decoded = Buffer.from(cursor, "base64url").toString("utf-8");
    const [snapshotId, offsetStr] = decoded.split(":");
    return { snapshotId, offset: parseInt(offsetStr, 10) };
  } catch {
    return null;
  }
}

function createCursor(snapshotId: string, offset: number): string {
  return Buffer.from(`${snapshotId}:${offset}`, "utf-8").toString("base64url");
}

function buildSnapshotId(feed: any): string {
  const activeKeys = feed.releases.map((r: any) => `${r.source}:${r.kind}:${r.id}@${r.version}`).sort();
  let hash = 0;
  for (const k of activeKeys) {
    for (let i = 0; i < k.length; i++) {
      hash = ((hash << 5) - hash) + k.charCodeAt(i);
      hash |= 0;
    }
  }
  return `snap_${Math.abs(hash).toString(36)}`;
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const channel = url.searchParams.get("channel") ?? "stable";
    const limitParam = url.searchParams.get("limit");
    const cursor = url.searchParams.get("cursor");

    if (!["stable", "beta", "all"].includes(channel)) {
      return NextResponse.json(
        { error: "Invalid channel. Must be 'stable', 'beta', or 'all'" },
        { status: 400 }
      );
    }

    const limit = limitParam ? Math.min(parseInt(limitParam, 10), MAX_LIMIT) : PAGE_LIMIT;
    if (isNaN(limit) || limit < 1) {
      return NextResponse.json(
        { error: "Invalid limit. Must be a positive integer" },
        { status: 400 }
      );
    }

    const db = await getDb();
    const catalog = new Catalog(db);
    const feed = await catalog.feed();

    let withdrawn = feed.withdrawn ?? [];
    if (channel !== "all") {
      withdrawn = withdrawn.filter((w: any) => w.channel === channel);
    }

    const snapshotId = buildSnapshotId(feed);

    const cursorData = parseCursor(cursor);
    let offset = 0;
    if (cursorData) {
      if (cursorData.snapshotId !== snapshotId) {
        return NextResponse.json(
          { error: "Cursor expired: catalog snapshot has changed", code: "CURSOR_EXPIRED" },
          { status: 410 }
        );
      }
      offset = cursorData.offset;
    }

    const pageItems = withdrawn.slice(offset, offset + limit);
    const hasMore = offset + limit < withdrawn.length;
    const nextCursor = hasMore ? createCursor(snapshotId, offset + limit) : null;

    return NextResponse.json({
      snapshotId,
      items: pageItems,
      nextCursor,
      total: withdrawn.length,
    }, {
      headers: {
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
        "X-Snapshot-ID": snapshotId,
      },
    });
  } catch (error) {
    console.error("v3 registry withdrawn error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}