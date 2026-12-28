"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import type { Channel, Manifest, Published } from "@skillbrew/registry/contracts";
import { fetchV3Page, fetchAllV3Pages, type V3Release, releaseToPublished } from "@/lib/v3-catalog";

const PAGE_SIZE = 16;

interface CacheEntry {
  items: Array<{ manifest: Manifest; published: Published }>;
  snapshotId: string;
  cursor: string | null;
  hasMore: boolean;
  loading: boolean;
  error: string | null;
}

interface UseV3CatalogReturn {
  items: Array<{ manifest: Manifest; published: Published }>;
  currentPage: number;
  totalPages: number;
  hasMore: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
  error: string | null;
  loadMore: () => Promise<void>;
  goToPage: (page: number) => void;
  refresh: () => Promise<void>;
  setChannel: (channel: Channel) => void;
  channel: Channel;
}

const channelCache = new Map<Channel, CacheEntry>();

function getCache(channel: Channel): CacheEntry {
  if (!channelCache.has(channel)) {
    channelCache.set(channel, {
      items: [],
      snapshotId: "",
      cursor: null,
      hasMore: true,
      loading: false,
      error: null,
    });
  }
  return channelCache.get(channel)!;
}

export function useV3Catalog(initialChannel: Channel = "stable"): UseV3CatalogReturn {
  const [channel, setChannelState] = useState<Channel>(initialChannel);
  const [currentPage, setCurrentPage] = useState(1);
  const [, forceUpdate] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  const cache = getCache(channel);
  const totalPages = Math.max(1, Math.ceil(cache.items.length / PAGE_SIZE));

  const clampPage = useCallback((page: number) => {
    return Math.max(1, Math.min(page, totalPages));
  }, [totalPages]);

  const loadPage = useCallback(async (page: number) => {
    const targetIndex = page * PAGE_SIZE - 1;
    if (targetIndex < cache.items.length) return;

    if (cache.loading || !cache.hasMore) return;

    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    cache.loading = true;
    cache.error = null;
    forceUpdate(n => n + 1);

    try {
      const result = await fetchV3Page<V3Release>(
        "/registry",
        channel,
        cache.cursor,
        200,
        controller.signal
      );

      if (!isMountedRef.current) return;

      if (cache.snapshotId && result.snapshotId !== cache.snapshotId) {
        throw new Error("Catalog snapshot changed");
      }

      cache.snapshotId = result.snapshotId;
      cache.cursor = result.nextCursor;
      cache.hasMore = !!result.nextCursor;

      const newItems = result.items.map(m => ({
        manifest: m as Manifest,
        published: releaseToPublished(m, channel),
      }));
      cache.items.push(...newItems);
      cache.error = null;
    } catch (err) {
      if (!isMountedRef.current) return;
      if (err instanceof Error && err.name === "AbortError") return;

      if (err instanceof Error && "code" in err && err.code === "CURSOR_EXPIRED") {
        cache.items = [];
        cache.cursor = null;
        cache.snapshotId = "";
        cache.hasMore = true;
        try {
          const result = await fetchV3Page<V3Release>("/registry", channel, null, 200);
          cache.snapshotId = result.snapshotId;
          cache.cursor = result.nextCursor;
          cache.hasMore = !!result.nextCursor;
          cache.items.push(...result.items.map(m => ({
            manifest: m as Manifest,
            published: releaseToPublished(m, channel),
          })));
          cache.error = null;
        } catch {
          cache.error = "카탈로그를 불러오지 못했습니다. 새로고침해 주세요.";
        }
      } else if (err instanceof Error && "code" in err && err.code === "RATE_LIMITED") {
        const retryAfter = (err as Error & { retryAfter?: number }).retryAfter ?? 5000;
        cache.error = `요청이 너무 많습니다. ${Math.ceil(retryAfter / 1000)}초 후 재시도합니다.`;
        setTimeout(() => { forceUpdate(n => n + 1); }, retryAfter);
      } else {
        cache.error = err instanceof Error ? err.message : "알 수 없는 오류";
      }
    } finally {
      if (isMountedRef.current) {
        cache.loading = false;
        forceUpdate(n => n + 1);
      }
    }
  }, [channel, cache]);

  const loadMore = useCallback(async () => {
    const nextPage = currentPage + 1;
    if (nextPage > totalPages) {
      await loadPage(nextPage);
    }
    setCurrentPage(p => clampPage(p + 1));
  }, [currentPage, totalPages, loadPage, clampPage]);

  const goToPage = useCallback((page: number) => {
    const clamped = clampPage(page);
    setCurrentPage(clamped);
    loadPage(clamped);
  }, [clampPage, loadPage]);

  const refresh = useCallback(async () => {
    cache.items = [];
    cache.cursor = null;
    cache.snapshotId = "";
    cache.hasMore = true;
    cache.error = null;
    setCurrentPage(1);
    await loadPage(1);
  }, [cache, loadPage]);

  const setChannel = useCallback((newChannel: Channel) => {
    if (newChannel === channel) return;
    setChannelState(newChannel);
    setCurrentPage(1);
    const newCache = getCache(newChannel);
    if (newCache.items.length === 0) {
      loadPage(1);
    }
  }, [channel, loadPage]);

  useEffect(() => {
    loadPage(1);
    return () => { if (abortRef.current) abortRef.current.abort(); };
  }, [channel, loadPage]);

  return {
    items: cache.items,
    currentPage,
    totalPages,
    hasMore: cache.hasMore,
    isLoading: cache.loading && cache.items.length === 0,
    isLoadingMore: cache.loading && cache.items.length > 0,
    error: cache.error,
    loadMore,
    goToPage,
    refresh,
    setChannel,
    channel,
  };
}