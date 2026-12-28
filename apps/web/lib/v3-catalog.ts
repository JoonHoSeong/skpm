import type { Channel, Manifest, Published } from "@skillbrew/registry/contracts";

export interface V3Page<T> {
  snapshotId: string;
  items: T[];
  nextCursor: string | null;
  total: number;
}

export interface V3Release extends Manifest {
  channel: string;
  url: string;
  publisher: string;
  publishedAt: string;
  previous: string | null;
}

export interface V3Withdrawn {
  key: string;
  channel: Channel;
  version: string;
}

const V3_BASE = "/api/v3/registry";
const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 500;

function buildUrl(endpoint: string, params: Record<string, string>): string {
  const url = new URL(V3_BASE + endpoint, window.location.origin);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  return url.toString();
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    signal,
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
  });
  if (!res.ok) {
    if (res.status === 410) {
      const err = new Error("Cursor expired") as Error & { code: string };
      err.code = "CURSOR_EXPIRED";
      throw err;
    }
    if (res.status === 429) {
      const retryAfter = res.headers.get("Retry-After");
      const err = new Error("Rate limited") as Error & { code: string; retryAfter?: number };
      err.code = "RATE_LIMITED";
      if (retryAfter) err.retryAfter = parseInt(retryAfter, 10) * 1000;
      throw err;
    }
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

export async function fetchV3Page<T>(
  endpoint: string,
  channel: Channel,
  cursor: string | null,
  limit = DEFAULT_LIMIT,
  signal?: AbortSignal
): Promise<V3Page<T>> {
  const params: Record<string, string> = { channel, limit: String(limit) };
  if (cursor) params.cursor = cursor;
  const url = buildUrl(endpoint, params);
  return fetchJson<V3Page<T>>(url, signal);
}

export async function fetchAllV3Pages<T>(
  endpoint: string,
  channel: Channel,
  limit = DEFAULT_LIMIT,
  maxItems = Infinity,
  signal?: AbortSignal
): Promise<{ items: T[]; snapshotId: string }> {
  const allItems: T[] = [];
  let cursor: string | null = null;
  let snapshotId = "";
  let firstPage = true;

  while (true) {
    const page: V3Page<T> = await fetchV3Page<T>(endpoint, channel, cursor, limit, signal);
    if (firstPage) {
      snapshotId = page.snapshotId;
      firstPage = false;
    } else if (page.snapshotId !== snapshotId) {
      throw new Error("Catalog snapshot changed during pagination");
    }
    allItems.push(...page.items);
    if (allItems.length >= maxItems || !page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return { items: allItems.slice(0, maxItems), snapshotId };
}

export function releaseToPublished(m: V3Release, channel: Channel): Published {
  return {
    ...m,
    channel,
    digest: m.digest,
  } as Published;
}