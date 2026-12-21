"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseArchiveResponse } from "../_lib/api";
import type { SearchResult } from "../_components/types";

export interface ArchiveSearchFilterState {
  from: string;
  to: string;
  driver: string;
  keyword: string;
  status: string;
}

export const ARCHIVE_SEARCH_PAGE_SIZE = 20;

export function useArchiveSearch(initialFilters: ArchiveSearchFilterState) {
  const [draft, setDraftState] = useState<ArchiveSearchFilterState>(initialFilters);
  const [applied, setApplied] = useState<ArchiveSearchFilterState>(initialFilters);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const initialRef = useRef(initialFilters);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const lastTargetPageRef = useRef(1);

  const execute = useCallback(async (filters: ArchiveSearchFilterState, targetPage: number) => {
    lastTargetPageRef.current = targetPage;
    const seq = ++requestSeqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        from: filters.from,
        to: filters.to,
        page: String(targetPage),
        limit: String(ARCHIVE_SEARCH_PAGE_SIZE),
      });
      if (filters.driver.trim()) params.set("driver", filters.driver.trim());
      if (filters.keyword.trim()) params.set("q", filters.keyword.trim());
      if (filters.status !== "all") params.set("status", filters.status);
      const response = await fetch(`/api/tms/epod/archive/assignments?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await parseArchiveResponse<SearchResult>(response);
      if (seq !== requestSeqRef.current) return;
      setResult(data);
      setPage(targetPage);
    } catch (err) {
      if (controller.signal.aborted || seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : "Gagal mencari arsip e-POD.");
      setResult(null);
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void execute(initialRef.current, 1);
    return () => {
      requestSeqRef.current += 1;
      abortRef.current?.abort();
    };
  }, [execute]);

  const setFilters = useCallback((patch: Partial<ArchiveSearchFilterState>) => {
    setDraftState((prev) => ({ ...prev, ...patch }));
  }, []);

  const search = useCallback(() => {
    const snapshot: ArchiveSearchFilterState = {
      ...draft,
      driver: draft.driver.trim(),
      keyword: draft.keyword.trim(),
    };
    setApplied(snapshot);
    return execute(snapshot, 1);
  }, [draft, execute]);

  const goToPage = useCallback(
    (targetPage: number) => {
      if (targetPage < 1) return Promise.resolve();
      return execute(applied, targetPage);
    },
    [applied, execute],
  );

  const retry = useCallback(
    () => execute(applied, lastTargetPageRef.current),
    [applied, execute],
  );

  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.limit)) : 1;

  return {
    draft,
    applied,
    setFilters,
    result,
    loading,
    error,
    page,
    totalPages,
    search,
    goToPage,
    retry,
  };
}
