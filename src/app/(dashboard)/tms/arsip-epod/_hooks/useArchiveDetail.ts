"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseArchiveResponse } from "../_lib/api";
import type { AssignmentDetail } from "../_components/types";

export function useArchiveDetail() {
  const [detail, setDetail] = useState<AssignmentDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async (id: string) => {
    const seq = ++requestSeqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoadedId(id);
    setLoading(true);
    setError(null);
    setDetail(null);
    try {
      const response = await fetch(`/api/tms/epod/archive/assignments/${id}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await parseArchiveResponse<AssignmentDetail>(response);
      if (seq !== requestSeqRef.current) return;
      setDetail(data);
    } catch (err) {
      if (controller.signal.aborted || seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : "Gagal memuat detail arsip.");
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, []);

  const clear = useCallback(() => {
    requestSeqRef.current += 1;
    abortRef.current?.abort();
    setLoadedId(null);
    setDetail(null);
    setLoading(false);
    setError(null);
  }, []);

  const retry = useCallback(() => {
    if (!loadedId) return Promise.resolve();
    return load(loadedId);
  }, [load, loadedId]);

  useEffect(
    () => () => {
      requestSeqRef.current += 1;
      abortRef.current?.abort();
    },
    [],
  );

  return { detail, loading, error, loadedId, load, clear, retry };
}
