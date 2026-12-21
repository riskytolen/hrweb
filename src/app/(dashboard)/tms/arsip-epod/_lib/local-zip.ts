import {
  EPOD_ARCHIVE_MANIFEST_FORMAT,
  EPOD_ARCHIVE_VERSION,
  type ArchiveManifest,
} from "@/lib/tms-epod-archive-shared";

export interface LocalZipFile {
  id: string;
  name: string;
  sizeBytes: number;
  files: Map<string, Uint8Array>;
  manifest: ArchiveManifest | null;
}

export interface LocalZipEntryMatch<T extends LocalZipFile = LocalZipFile> {
  data: Uint8Array;
  zip: T;
}

export function parseArchiveManifest(files: Map<string, Uint8Array>): ArchiveManifest | null {
  const bytes = files.get("manifest.json");
  if (!bytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<ArchiveManifest>;
    if (
      parsed.format !== EPOD_ARCHIVE_MANIFEST_FORMAT ||
      parsed.version !== EPOD_ARCHIVE_VERSION ||
      !Array.isArray(parsed.files) ||
      !parsed.files.every((entry) => entry && typeof entry.path === "string")
    ) {
      return null;
    }
    return parsed as ArchiveManifest;
  } catch {
    return null;
  }
}

export function findLocalZipEntry<T extends LocalZipFile>(
  openedZips: T[],
  entryPath: string | null | undefined,
  options?: { jobId?: string | null },
): LocalZipEntryMatch<T> | null {
  if (!entryPath) return null;
  for (let index = openedZips.length - 1; index >= 0; index -= 1) {
    const zip = openedZips[index];
    const data = zip.files.get(entryPath);
    if (!data) continue;
    if (zip.manifest) {
      if (options?.jobId && zip.manifest.jobId !== options.jobId) continue;
      if (!zip.manifest.files.some((entry) => entry.path === entryPath)) continue;
    }
    return { data, zip };
  }
  return null;
}
