import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { Catalog } from "@/lib/catalog";
import { Feed } from "@skillbrew/registry/v2";

const PAGE_LIMIT = 200;
const MAX_LIMIT = 500;

interface V3Response<T> {
  snapshotId: string;
  items: T[];
  nextCursor: string | null;
  total: number;
}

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

function buildSnapshotId(feed: Feed): string {
  // Create a deterministic snapshot ID from the feed's active releases
  const activeKeys = feed.releases.map(r => `${r.source}:${r.kind}:${r.id}@${r.version}`).sort();
  // Use a hash of the active keys as snapshot ID (truncated)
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
    const includeHistory = url.searchParams.get("history") === "true";
    const includeWithdrawn = url.searchParams.get("withdrawn") === "true";

    // Validate channel
    if (!["stable", "beta"].includes(channel)) {
      return NextResponse.json(
        { error: "Invalid channel. Must be 'stable' or 'beta'" },
        { status: 400 }
      );
    }

    // Validate limit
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

    // Filter releases by channel
    const activeReleases = feed.releases.filter(r => r.channel === channel);
    const snapshotId = buildSnapshotId(feed);

    // Parse cursor
    const cursorData = parseCursor(cursor);
    let offset = 0;
    if (cursorData) {
      if (cursorData.snapshotId !== snapshotId) {
        // Snapshot changed - cursor is invalid
        return NextResponse.json(
          { error: "Cursor expired: catalog snapshot has changed", code: "CURSOR_EXPIRED" },
          { status: 410 }
        );
      }
      offset = cursorData.offset;
    }

    // Get page of items
    const pageItems = activeReleases.slice(offset, offset + limit);
    const hasMore = offset + limit < activeReleases.length;
    const nextCursor = hasMore ? createCursor(snapshotId, offset + limit) : null;

    const response: V3Response<any> = {
      snapshotId,
      items: pageItems,
      nextCursor,
      total: activeReleases.length,
    };

    return NextResponse.json(response, {
      headers: {
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
        "X-Snapshot-ID": snapshotId,
      },
    });
  } catch (error) {
    console.error("v3 registry error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}