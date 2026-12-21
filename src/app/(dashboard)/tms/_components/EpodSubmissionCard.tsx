"use client";

import { ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  formatDistance,
  EPOD_RESULT_LABEL,
  type EpodSubmission,
} from "@/lib/tms-epod";
import ImageGallery, { type GalleryImageItem } from "@/components/ui/ImageGallery";

export interface EpodSubmissionView {
  submission: EpodSubmission;
  photos: GalleryImageItem[];
  signature: GalleryImageItem | null;
}

interface EpodSubmissionCardProps extends EpodSubmissionView {
  onSelectEvidence?: (item: GalleryImageItem) => void;
  showItems?: boolean;
}

const ACTOR_LABEL: Record<string, string> = {
  WEB_ADMIN: "Admin Web",
  DRIVER: "Driver",
  HELPER: "Helper",
};

function formatDateTime(value: string | null): string {
  if (!value) return "–";
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return "–";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(parsed));
}

export default function EpodSubmissionCard({
  submission,
  photos,
  signature,
  onSelectEvidence,
  showItems = true,
}: EpodSubmissionCardProps) {
  const handleSelect = onSelectEvidence ? (item: GalleryImageItem) => onSelectEvidence(item) : undefined;
  const signatureNeedsZip = signature && !signature.src && signature.source === "local-zip";

  return (
    <div
      className={cn(
        "rounded-2xl border p-3.5 sm:p-4",
        submission.isCurrent ? "border-border bg-card" : "border-dashed border-border bg-muted/25",
      )}
    >
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="rounded-full bg-primary/10 px-2 py-0.5 font-bold text-primary">
          Versi {submission.version}
        </span>
        {submission.isCurrent && (
          <span className="rounded-full bg-success-light px-2 py-0.5 font-semibold text-success">Aktif</span>
        )}
        {submission.result && (
          <span className="font-semibold text-foreground">{EPOD_RESULT_LABEL[submission.result]}</span>
        )}
        {submission.actorType && (
          <span className="text-muted-foreground">{ACTOR_LABEL[submission.actorType] ?? submission.actorType}</span>
        )}
        {submission.distanceMeters !== null && (
          <span
            className={cn(
              "tabular-nums",
              submission.geofenceOk === false ? "text-danger" : "text-muted-foreground",
            )}
          >
            {formatDistance(submission.distanceMeters)} dari titik
          </span>
        )}
      </div>

      <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {submission.recipientName && (
          <>
            <dt className="font-semibold">Penerima</dt>
            <dd className="text-foreground">{submission.recipientName}</dd>
          </>
        )}
        {submission.note && (
          <>
            <dt className="font-semibold">Catatan</dt>
            <dd className="break-words text-foreground">{submission.note}</dd>
          </>
        )}
        {submission.outOfRadiusReason && (
          <>
            <dt className="font-semibold text-danger">Alasan luar radius</dt>
            <dd className="break-words text-foreground">{submission.outOfRadiusReason}</dd>
          </>
        )}
        <dt className="font-semibold">Waktu server</dt>
        <dd className="tabular-nums text-foreground">{formatDateTime(submission.capturedAtServer)}</dd>
        {submission.capturedAtDevice && (
          <>
            <dt className="font-semibold">Waktu perangkat</dt>
            <dd className="tabular-nums text-foreground">{formatDateTime(submission.capturedAtDevice)}</dd>
          </>
        )}
      </dl>

      {showItems && submission.items.length > 0 && (
        <div className="mt-3 overflow-hidden rounded-xl border border-border">
          <table className="w-full border-collapse text-left text-[11px]">
            <caption className="px-2.5 py-1.5 text-left font-semibold text-muted-foreground">
              Barang ({submission.items.length})
            </caption>
            <thead>
              <tr className="border-y border-border bg-muted/60 text-[10px] uppercase tracking-wider text-muted-foreground">
                <th scope="col" className="px-2.5 py-1.5 font-semibold">
                  Nama Barang
                </th>
                <th scope="col" className="w-16 px-2.5 py-1.5 text-right font-semibold">
                  Jumlah
                </th>
                <th scope="col" className="w-20 px-2.5 py-1.5 font-semibold">
                  Satuan
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {submission.items.map((item, index) => (
                <tr key={`${item.name}-${index}`}>
                  <td className="break-words px-2.5 py-1.5 font-medium text-foreground">{item.name}</td>
                  <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-bold tabular-nums text-foreground">
                    {item.quantity.toLocaleString("id-ID")}
                  </td>
                  <td className="break-words px-2.5 py-1.5 text-muted-foreground">{item.unit ? item.unit : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {photos.length > 0 ? (
        <div className="mt-3">
          <ImageGallery
            items={photos}
            onSelect={handleSelect}
            columnsClassName="grid-cols-2 sm:grid-cols-3 md:grid-cols-4"
          />
          {photos.some((item) => item.caption === "Diarsipkan") && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              Foto berlabel “Diarsipkan” sudah dipindahkan ke backup lokal. Buka menu Arsip e-POD untuk melihatnya.
            </p>
          )}
        </div>
      ) : (
        <p className="mt-3 flex items-center gap-1.5 rounded-xl border border-dashed border-border bg-muted/20 px-3 py-2.5 text-[11px] text-muted-foreground">
          <ImageIcon className="h-3.5 w-3.5 shrink-0" />
          {submission.evidencePurgedAt ? "Foto sudah dibersihkan (masa retensi)." : "Foto tidak tersedia."}
        </p>
      )}

      <div className="mt-3 rounded-2xl border border-border bg-muted/30 p-3">
        <p className="text-[11px] font-semibold text-muted-foreground">Tanda tangan penerima</p>
        {signature ? (
          <>
            <div className="mt-2 max-w-md">
              <ImageGallery items={[signature]} columnsClassName="grid-cols-1" onSelect={handleSelect} />
            </div>
            {signatureNeedsZip && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                {signature.caption === "Diarsipkan"
                  ? "Tanda tangan sudah diarsipkan ke backup lokal. Buka menu Arsip e-POD untuk melihatnya."
                  : "Tanda tangan tersedia di ZIP lokal backup. Buka ZIP yang sesuai untuk menampilkannya."}
              </p>
            )}
          </>
        ) : (
          <p className="mt-1 text-[11px] text-muted-foreground">
            {submission.evidencePurgedAt
              ? "Tanda tangan sudah dibersihkan (masa retensi)."
              : "Tanda tangan belum tersedia untuk versi ini."}
          </p>
        )}
      </div>
    </div>
  );
}
