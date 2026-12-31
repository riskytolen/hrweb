"use client";

import { Wallet } from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import RouteGuard from "@/components/RouteGuard";

export default function PettyCashPage() {
  return (
    <RouteGuard permission="petty-cash">
      <div className="space-y-4">
        <PageHeader
          title="Petty Cash"
          description="Menu Petty Cash sedang disiapkan ulang"
          icon={Wallet}
        />

        <div className="flex min-h-[320px] flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-muted">
            <Wallet className="h-6 w-6 text-muted-foreground" />
          </div>
          <h2 className="text-base font-bold text-foreground">Menu sedang dikosongkan</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            Tampilan dan data Petty Cash lama sudah dihapus. Halaman baru belum tersedia.
          </p>
        </div>
      </div>
    </RouteGuard>
  );
}
