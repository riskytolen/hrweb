import { authorizeEpodArchiveAdmin } from "@/lib/tms-epod-archive-auth";
import { epodError, epodJson } from "@/lib/tms-epod-auth";
import { ArchiveError, getArchiveJob } from "@/lib/tms-epod-archive";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const auth = await authorizeEpodArchiveAdmin();
  if (!auth.ok) return auth.response;

  const { jobId } = await params;
  if (!jobId) return epodError("ID backup tidak valid.", 400);

  try {
    const job = await getArchiveJob(jobId);
    if (!job) return epodError("Backup tidak ditemukan.", 404);
    return epodJson({ data: { job } });
  } catch (error) {
    if (error instanceof ArchiveError) return epodError(error.message, error.status);
    const message = error instanceof Error ? error.message : "Gagal memuat backup e-POD.";
    return epodError(message, 502);
  }
}
