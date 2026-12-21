"use client";

import { useEffect, useState } from "react";

export interface LocalObjectSource {
  id: string;
  data: Uint8Array;
  mimeType: string | null;
}

/** Membuat object URL untuk data ZIP yang ditampilkan dan mencabutnya saat data berubah/unmount. */
export function useLocalObjectUrls(sources: LocalObjectSource[]): Map<string, string> {
  const [urls, setUrls] = useState<Map<string, string>>(() => new Map());

  useEffect(() => {
    const next = new Map<string, string>();
    for (const source of sources) {
      const blob = new Blob([new Uint8Array(source.data)], {
        type: source.mimeType || "application/octet-stream",
      });
      next.set(source.id, URL.createObjectURL(blob));
    }
    // Sinkronisasi hasil object URL dengan data lokal yang sedang ditampilkan.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrls(next);
    return () => {
      for (const url of next.values()) URL.revokeObjectURL(url);
    };
  }, [sources]);

  return urls;
}
