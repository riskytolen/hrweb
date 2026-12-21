import { authorizeEpod } from "@/lib/tms-epod-auth";
import { epodError, epodJson } from "@/lib/tms-epod-auth";
import { ArchiveError, searchArchiveAssignments } from "@/lib/tms-epod-archive";
import {
  EPOD_ARCHIVE_MAX_DAYS_RANGE,
  addDays,
  daysBetween,
  isValidIsoDate,
  todayJakarta,
} from "@/lib/tms-epod-archive-shared";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authorizeEpod(false);
  if (!auth.ok) return auth.response;
  if (auth.context.accountType !== "internal") {
    return epodError("Arsip e-POD hanya dapat diakses oleh pengguna internal.", 403);
  }

  const url = new URL(request.url);
  const toParam = url.searchParams.get("to") ?? "";
  const fromParam = url.searchParams.get("from") ?? "";
  const to = isValidIsoDate(toParam) ? toParam : todayJakarta();
  const from = isValidIsoDate(fromParam) ? fromParam : addDays(to, -30);
  if (daysBetween(from, to) > EPOD_ARCHIVE_MAX_DAYS_RANGE) {
    return epodError("Rentang tanggal maksimal 366 hari.", 400);
  }

  try {
    const result = await searchArchiveAssignments(
      {
        from,
        to,
        driver: url.searchParams.get("driver") ?? undefined,
        q: url.searchParams.get("q") ?? undefined,
        status: url.searchParams.get("status") ?? undefined,
        page: Number(url.searchParams.get("page") ?? 1) || 1,
        limit: Number(url.searchParams.get("limit") ?? 20) || 20,
      },
      auth.context.allowedClientIds,
    );
    return epodJson({ data: result });
  } catch (error) {
    if (error instanceof ArchiveError) return epodError(error.message, error.status);
    const message = error instanceof Error ? error.message : "Gagal mencari arsip e-POD.";
    return epodError(message, 502);
  }
}
