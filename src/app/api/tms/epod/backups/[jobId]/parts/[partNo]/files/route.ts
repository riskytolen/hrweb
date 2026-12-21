import { authorizeEpodArchiveAdmin } from "@/lib/tms-epod-archive-auth";
import { epodError, epodJson } from "@/lib/tms-epod-auth";
import { ArchiveError, getArchivePartExport } from "@/lib/tms-epod-archive";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ jobId: string; partNo: string }> },
) {
  const auth = await authorizeEpodArchiveAdmin();
  if (!auth.ok) return auth.response;

  const { jobId, partNo } = await params;
  const parsedPart = Number(partNo);
  if (!jobId || !Number.isInteger(parsedPart) || parsedPart < 1) {
    return epodError("Nomor bagian backup tidak valid.", 400);
  }

  try {
    const result = await getArchivePartExport(jobId, parsedPart);
    if (!result) return epodError("Bagian backup tidak ditemukan.", 404);
    return epodJson({ data: result });
  } catch (error) {
    if (error instanceof ArchiveError) return epodError(error.message, error.status);
    const message = error instanceof Error ? error.message : "Gagal menyiapkan file backup e-POD.";
    return epodError(message, 502);
  }
}
