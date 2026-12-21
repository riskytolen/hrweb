import { authorizeEpod, epodError, epodJson } from "@/lib/tms-epod-auth";
import { ArchiveError, getArchiveAssignmentDetail } from "@/lib/tms-epod-archive";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ assignmentId: string }> },
) {
  const auth = await authorizeEpod(false);
  if (!auth.ok) return auth.response;
  if (auth.context.accountType !== "internal") {
    return epodError("Arsip e-POD hanya dapat diakses oleh pengguna internal.", 403);
  }

  const { assignmentId } = await params;
  if (!assignmentId) return epodError("ID assignment tidak valid.", 400);

  try {
    const detail = await getArchiveAssignmentDetail(assignmentId, auth.context.allowedClientIds);
    if (!detail) return epodError("Data e-POD tidak ditemukan.", 404);
    return epodJson({ data: detail });
  } catch (error) {
    if (error instanceof ArchiveError) return epodError(error.message, error.status);
    const message = error instanceof Error ? error.message : "Gagal memuat detail arsip e-POD.";
    return epodError(message, 502);
  }
}
