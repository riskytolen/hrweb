"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Loader2, TriangleAlert } from "lucide-react";
import Modal from "@/components/ui/Modal";
import ImageViewer from "@/components/ui/ImageViewer";
import type { GalleryImageItem } from "@/components/ui/ImageGallery";
import {
  type EpodEvidence,
  type EpodStop,
  type EpodSubmission,
} from "@/lib/tms-epod";
import { EpodSubmissionVersions } from "./EpodStopEvidence";
import type { EpodSubmissionView } from "./EpodSubmissionCard";

interface EvidenceWithUrl extends EpodEvidence {
  signedUrl: string | null;
}

interface StopDetailResponse {
  data?: {
    stop: EpodStop;
    submissions: EpodSubmission[];
    evidenceBySubmission?: Record<string, EvidenceWithUrl[]>;
  };
  error?: string;
}

function toGalleryItem(item: EvidenceWithUrl): GalleryImageItem {
  const isSignature = item.evidenceType === "RECIPIENT_SIGNATURE";
  const src = item.signedUrl ?? null;
  return {
    id: item.id,
    src,
    alt: item.originalFilename ?? (isSignature ? "Tanda tangan penerima" : "Foto bukti"),
    kind: isSignature ? "signature" : "photo",
    source: src ? "online" : item.archivedAt ? "local-zip" : undefined,
    availability: src ? "ready" : "missing",
    caption: src ? "Online" : item.archivedAt ? "Diarsipkan" : "Belum tersedia",
  };
}

export default function EpodEvidenceGallery({
  stopId,
  refreshKey,
}: {
  stopId: string;
  refreshKey: number;
}) {
  const [detail, setDetail] = useState<StopDetailResponse["data"] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const viewerTitleId = useId();

  const load = useCallback(async () => {
    setViewerId(null);
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/tms/epod/stops/${stopId}`, { cache: "no-store" });
      const payload = (await response.json()) as StopDetailResponse;
      if (!response.ok || payload.error) {
        setError(payload.error ?? "Gagal memuat bukti.");
        setDetail(null);
        return;
      }
      setDetail(payload.data ?? null);
    } catch {
      setError("Gagal memuat bukti e-POD.");
    } finally {
      setLoading(false);
    }
  }, [stopId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, refreshKey]);

  const submissionViews = useMemo<EpodSubmissionView[]>(() => {
    const submissions = detail?.submissions ?? [];
    return submissions.map((submission) => {
      const evidence = (detail?.evidenceBySubmission?.[submission.id] ?? [])
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      const photos: GalleryImageItem[] = [];
      let signature: GalleryImageItem | null = null;
      for (const item of evidence) {
        const galleryItem = toGalleryItem(item);
        if (galleryItem.kind === "signature") {
          if (!signature) signature = galleryItem;
        } else {
          photos.push(galleryItem);
        }
      }
      return { submission, photos, signature };
    });
  }, [detail]);

  const viewerItems = useMemo(
    () =>
      submissionViews
        .flatMap((entry) => [...entry.photos, ...(entry.signature ? [entry.signature] : [])])
        .filter((item) => Boolean(item.src)),
    [submissionViews],
  );
  const viewerIndex = viewerId ? viewerItems.findIndex((item) => item.id === viewerId) : -1;
  const viewerItem = viewerIndex >= 0 ? viewerItems[viewerIndex] : null;

  const navigateViewer = (delta: number) => {
    if (viewerItems.length === 0 || viewerIndex < 0) return;
    const nextIndex = (viewerIndex + delta + viewerItems.length) % viewerItems.length;
    setViewerId(viewerItems[nextIndex].id);
  };

  if (loading && !detail) {
    return (
      <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Memuat bukti…
      </div>
    );
  }

  if (error) {
    return (
      <p className="flex items-center gap-1.5 py-3 text-xs text-danger">
        <TriangleAlert className="h-3.5 w-3.5" /> {error}
      </p>
    );
  }

  if (submissionViews.length === 0) {
    return <p className="py-3 text-xs text-muted-foreground">Belum ada bukti untuk titik ini.</p>;
  }

  return (
    <>
      <EpodSubmissionVersions
        submissions={submissionViews}
        onSelectEvidence={(item) => setViewerId(item.id)}
      />

      {viewerItem && (
        <Modal
          onClose={() => setViewerId(null)}
          labelledBy={viewerTitleId}
          panelClassName="h-[min(88dvh,780px)] max-w-4xl border-border"
        >
          <ImageViewer
            titleId={viewerTitleId}
            item={viewerItem}
            index={viewerIndex}
            total={viewerItems.length}
            title={detail?.stop.pointName || "Galeri Foto e-POD"}
            subtitle={detail?.stop.address || undefined}
            onBack={() => setViewerId(null)}
            onClose={() => setViewerId(null)}
            onPrevious={() => navigateViewer(-1)}
            onNext={() => navigateViewer(1)}
          />
        </Modal>
      )}
    </>
  );
}
