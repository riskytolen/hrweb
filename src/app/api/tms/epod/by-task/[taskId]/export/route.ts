import { canExportEpodReport } from "@/lib/tms-epod";
import { authorizeEpod, epodError, epodJson } from "@/lib/tms-epod-auth";
import {
  getAssignmentByTask,
  getAssignmentExportData,
  getSnapshotExportDataByTask,
} from "@/lib/tms-epod-data";

export const dynamic = "force-dynamic";

const EXPORT_UNAVAILABLE_MESSAGE =
  "Laporan PDF hanya tersedia setelah FO selesai atau seluruh e-POD selesai.";

/**
 * Data laporan PDF e-POD untuk satu FO.
 *
 * Tersedia bila e-POD sudah selesai (COMPLETED) atau FO sudah selesai
 * (ENDED) meski bukti e-POD belum lengkap/kosong. Bila FO selesai belum
 * memiliki assignment e-POD, rute diambil dari snapshot Live Track dan
 * seluruh bukti ditandai tidak tersedia.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await authorizeEpod(false);
  if (!auth.ok) return auth.response;

  const { taskId } = await params;
  if (!taskId) return epodError("ID task tidak valid.", 400);

  try {
    const summary = await getAssignmentByTask(taskId, auth.context.allowedClientIds);
    if (summary) {
      if (!canExportEpodReport(summary.assignment)) {
        return epodError(EXPORT_UNAVAILABLE_MESSAGE, 409);
      }
      const data = await getAssignmentExportData(summary.assignment.id, auth.context.allowedClientIds);
      if (!data) {
        return epodError("Data e-POD belum tersedia untuk FO ini.", 404);
      }
      return epodJson({ data });
    }

    const snapshotData = await getSnapshotExportDataByTask(taskId, auth.context.allowedClientIds);
    if (!snapshotData) {
      return epodError("Data e-POD belum tersedia untuk FO ini.", 404);
    }
    if (!canExportEpodReport(snapshotData.assignment)) {
      return epodError(EXPORT_UNAVAILABLE_MESSAGE, 409);
    }
    return epodJson({ data: snapshotData });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menyiapkan data laporan e-POD.";
    return epodError(message, 502);
  }
}
