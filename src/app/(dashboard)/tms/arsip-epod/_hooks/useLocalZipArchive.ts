"use client";

import { useCallback, useState } from "react";
import { readZipStore } from "@/lib/zip-store";
import {
  findLocalZipEntry,
  parseArchiveManifest,
  type LocalZipEntryMatch,
  type LocalZipFile,
} from "../_lib/local-zip";

export type OpenedLocalZip = LocalZipFile;
export type { LocalZipEntryMatch };

export function useLocalZipArchive() {
  const [openedZips, setOpenedZips] = useState<OpenedLocalZip[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openFiles = useCallback(async (fileList: FileList | File[] | null) => {
    if (!fileList) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setLoading(true);
    setError(null);
    const additions: OpenedLocalZip[] = [];
    const errors: string[] = [];

    for (const file of files) {
      try {
        const buffer = await file.arrayBuffer();
        const parsed = readZipStore(buffer);
        additions.push({
          id: `${file.name}::${file.size}::${file.lastModified}`,
          name: file.name,
          sizeBytes: file.size,
          files: parsed.files,
          manifest: parseArchiveManifest(parsed.files),
        });
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : "ZIP tidak valid atau rusak."}`);
      }
    }

    if (additions.length > 0) {
      setOpenedZips((prev) => {
        const map = new Map(prev.map((zip) => [zip.id, zip]));
        for (const addition of additions) map.set(addition.id, addition);
        return [...map.values()];
      });
    }
    if (errors.length > 0) setError(errors.join(" "));
    setLoading(false);
  }, []);

  const removeZip = useCallback((id: string) => {
    setOpenedZips((prev) => prev.filter((zip) => zip.id !== id));
    setError(null);
  }, []);

  const clearZips = useCallback(() => {
    setOpenedZips([]);
    setError(null);
  }, []);

  const findEntry = useCallback(
    (entryPath: string | null | undefined, options?: { jobId?: string | null }) =>
      findLocalZipEntry(openedZips, entryPath, options),
    [openedZips],
  );

  return { openedZips, loading, error, openFiles, removeZip, clearZips, findEntry };
}
