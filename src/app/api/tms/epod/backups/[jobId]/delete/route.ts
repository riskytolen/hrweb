import { authorizeEpodArchiveAdmin } from "@/lib/tms-epod-archive-auth";
import { epodError, epodJson } from "@/lib/tms-epod-auth";
import { ArchiveError, deleteArchiveBatch } from "@/lib/tms-epod-archive";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const auth = await authorizeEpodArchiveAdmin();
  if (!auth.ok) return auth.response;

  const { jobId } = await params;
  if (!jobId) return epodError("ID backup tidak valid.", 400);

  try {
    const result = await deleteArchiveBatch(jobId, auth.context.userId);
    return epodJson({ data: result });
  } catch (error) {
    if (error instanceof ArchiveError) return epodError(error.message, error.status);
    const message = error instanceof Error ? error.message : "Gagal menghapus file bukti e-POD.";
    return epodError(message, 502);
  }
}
