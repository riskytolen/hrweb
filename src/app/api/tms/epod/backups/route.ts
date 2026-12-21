import { authorizeEpodArchiveAdmin } from "@/lib/tms-epod-archive-auth";
import { epodError, epodJson } from "@/lib/tms-epod-auth";
import {
  ArchiveError,
  createArchiveJob,
  getArchiveJob,
  getArchiveMonthPreview,
  listArchiveJobs,
} from "@/lib/tms-epod-archive";
import { isValidMonth } from "@/lib/tms-epod-archive-shared";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authorizeEpodArchiveAdmin();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const month = url.searchParams.get("month") ?? "";
  if (!isValidMonth(month)) return epodError("Format bulan harus YYYY-MM.", 400);

  try {
    const [weeks, jobs] = await Promise.all([
      getArchiveMonthPreview(month),
      listArchiveJobs(month),
    ]);
    return epodJson({ data: { month, weeks, jobs } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memuat data backup e-POD.";
    return epodError(message, 502);
  }
}

export async function POST(request: Request) {
  const auth = await authorizeEpodArchiveAdmin();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return epodError("Body permintaan tidak valid.", 400);
  }
  const source = (body ?? {}) as Record<string, unknown>;
  const month = typeof source.month === "string" ? source.month.trim() : "";
  const periodStart = typeof source.periodStart === "string" ? source.periodStart.trim() : "";
  const periodEnd = typeof source.periodEnd === "string" ? source.periodEnd.trim() : "";

  try {
    const created = await createArchiveJob({
      month,
      periodStart,
      periodEnd,
      userId: auth.context.userId,
      userEmail: auth.context.email,
    });
    const job = await getArchiveJob(created.jobId);
    return epodJson({ data: { job } }, 201);
  } catch (error) {
    if (error instanceof ArchiveError) return epodError(error.message, error.status);
    const message = error instanceof Error ? error.message : "Gagal membuat backup e-POD.";
    return epodError(message, 502);
  }
}
