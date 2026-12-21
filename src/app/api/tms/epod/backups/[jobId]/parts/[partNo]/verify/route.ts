import { authorizeEpodArchiveAdmin } from "@/lib/tms-epod-archive-auth";
import { epodError, epodJson } from "@/lib/tms-epod-auth";
import { ArchiveError, verifyArchivePart, type VerifyPartPayload } from "@/lib/tms-epod-archive";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ jobId: string; partNo: string }> },
) {
  const auth = await authorizeEpodArchiveAdmin();
  if (!auth.ok) return auth.response;

  const { jobId, partNo } = await params;
  const parsedPart = Number(partNo);
  if (!jobId || !Number.isInteger(parsedPart) || parsedPart < 1) {
    return epodError("Nomor bagian backup tidak valid.", 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return epodError("Body verifikasi tidak valid.", 400);
  }
  const source = (body ?? {}) as Record<string, unknown>;
  const rawFiles = Array.isArray(source.files) ? source.files : [];
  const payload: VerifyPartPayload = {
    fileName: typeof source.fileName === "string" ? source.fileName.trim() : "",
    fileSize: typeof source.fileSize === "number" ? source.fileSize : Number(source.fileSize),
    sha256: typeof source.sha256 === "string" && source.sha256.trim() ? source.sha256.trim() : null,
    files: rawFiles.map((entry) => {
      const row = (entry ?? {}) as Record<string, unknown>;
      return {
        path: typeof row.path === "string" ? row.path : "",
        size: typeof row.size === "number" ? row.size : Number(row.size),
        crc32: typeof row.crc32 === "string" ? row.crc32.toLowerCase() : "",
      };
    }),
  };

  try {
    const job = await verifyArchivePart(jobId, parsedPart, payload, auth.context.userId);
    return epodJson({ data: { job } });
  } catch (error) {
    if (error instanceof ArchiveError) return epodError(error.message, error.status);
    const message = error instanceof Error ? error.message : "Gagal memverifikasi bagian backup.";
    return epodError(message, 502);
  }
}
