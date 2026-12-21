import "server-only";

import { NextResponse } from "next/server";
import { createClient } from "./supabase-server";
import { parsePermissions, type AccountType } from "./permissions";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export interface EpodArchiveAdminContext {
  userId: string;
  email: string | null;
  name: string | null;
}

export type EpodArchiveAdminResult =
  | { ok: true; context: EpodArchiveAdminContext }
  | { ok: false; response: NextResponse };

function archiveError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE_HEADERS });
}

/**
 * Backup/verifikasi/penghapusan arsip ePOD hanya untuk Super Admin internal.
 * Pemeriksaan dilakukan di server; UI hanya menyembunyikan tombol.
 */
export async function authorizeEpodArchiveAdmin(): Promise<EpodArchiveAdminResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, response: archiveError("Sesi login telah berakhir. Silakan masuk kembali.", 401) };
  }

  const { data: profile } = await supabase
    .from("user_profiles")
    .select("status, account_type, email, nama, roles(id, nama, level, permissions, status)")
    .eq("id", user.id)
    .single();

  const roleRelation = profile?.roles;
  const role = Array.isArray(roleRelation) ? roleRelation[0] : roleRelation;
  const permissions = parsePermissions(role?.permissions);
  const accountType: AccountType = profile?.account_type === "external" ? "external" : "internal";
  const roleActive = role?.status !== "Tidak Aktif";
  const isSuperAdmin =
    profile?.status === "Aktif" &&
    accountType === "internal" &&
    roleActive &&
    ((typeof role?.level === "number" && role.level >= 100) || permissions.includes("all"));

  if (!isSuperAdmin) {
    return {
      ok: false,
      response: archiveError("Hanya Super Admin internal yang dapat mengelola backup arsip e-POD.", 403),
    };
  }

  const record = profile as { email?: string | null; nama?: string | null } | null;
  return {
    ok: true,
    context: {
      userId: user.id,
      email: record?.email ?? user.email ?? null,
      name: record?.nama ?? null,
    },
  };
}
