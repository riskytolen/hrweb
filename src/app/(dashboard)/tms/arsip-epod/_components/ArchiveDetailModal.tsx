"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, CalendarDays, FileSearch, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import Modal from "@/components/ui/Modal";
import ModalHeader from "@/components/ui/ModalHeader";
import ModalBody from "@/components/ui/ModalBody";
import Button from "@/components/ui/Button";
import ImageViewer from "@/components/ui/ImageViewer";
import type { GalleryImageItem } from "@/components/ui/ImageGallery";
import { cn } from "@/lib/utils";
import { formatDateId } from "@/lib/tms-epod-archive-shared";
import EpodStopEvidence from "@/app/(dashboard)/tms/_components/EpodStopEvidence";
import type { EpodSubmissionView } from "@/app/(dashboard)/tms/_components/EpodSubmissionCard";
import LocalZipPanel from "./LocalZipPanel";
import { useLocalObjectUrls, type LocalObjectSource } from "../_hooks/useLocalObjectUrls";
import type { LocalZipEntryMatch, OpenedLocalZip } from "../_hooks/useLocalZipArchive";
import type { AssignmentDetail, DetailStop, SearchItem } from "./types";

interface ArchiveDetailModalProps {
  assignmentId: string;
  summary: SearchItem | null;
  detail: AssignmentDetail | null;
  detailLoading: boolean;
  detailError: string | null;
  onRetryDetail: () => void;
  onClose: () => void;
  openedZips: OpenedLocalZip[];
  zipLoading: boolean;
  zipError: string | null;
  onOpenZipFiles: (files: FileList | null) => void;
  onRemoveZip: (id: string) => void;
  onClearZips: () => void;
  findLocalEntry: (
    entryPath: string | null | undefined,
    options?: { jobId?: string | null },
  ) => LocalZipEntryMatch | null;
}

interface DetailView {
  stops: Array<{ stop: DetailStop["stop"]; submissions: EpodSubmissionView[] }>;
  expectedArchiveCount: number;
  matchedArchiveCount: number;
}

export default function ArchiveDetailModal({
  assignmentId,
  summary,
  detail,
  detailLoading,
  detailError,
  onRetryDetail,
  onClose,
  openedZips,
  zipLoading,
  zipError,
  onOpenZipFiles,
  onRemoveZip,
  onClearZips,
  findLocalEntry,
}: ArchiveDetailModalProps) {
  const titleId = useId();
  const viewerTitleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const detailScrollRef = useRef(0);
  const [activePhotoId, setActivePhotoId] = useState<string | null>(null);

  const localSources = useMemo<LocalObjectSource[]>(() => {
    if (!detail) return [];
    const sources: LocalObjectSource[] = [];
    const seen = new Set<string>();
    for (const stopEntry of detail.stops) {
      for (const submissionEntry of stopEntry.submissions) {
        for (const evidence of submissionEntry.evidence) {
          if (seen.has(evidence.id)) continue;
          const entryPath = evidence.archive?.entryPath ?? evidence.archiveEntryPath;
          const match = findLocalEntry(entryPath, { jobId: evidence.archive?.jobId ?? null });
          if (!match) continue;
          seen.add(evidence.id);
          sources.push({ id: evidence.id, data: match.data, mimeType: evidence.mimeType });
        }
      }
    }
    return sources;
  }, [detail, findLocalEntry]);

  const localUrls = useLocalObjectUrls(localSources);

  const detailView = useMemo<DetailView>(() => {
    if (!detail) {
      return { stops: [], expectedArchiveCount: 0, matchedArchiveCount: 0 };
    }
    let expectedArchiveCount = 0;
    let matchedArchiveCount = 0;
    const stops = detail.stops.map((stopEntry) => {
      const submissions: EpodSubmissionView[] = stopEntry.submissions.map(({ submission, evidence }) => {
        const photos: GalleryImageItem[] = [];
        let signature: GalleryImageItem | null = null;
        const sorted = evidence
          .slice()
          .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

        for (const item of sorted) {
          const entryPath = item.archive?.entryPath ?? item.archiveEntryPath;
          const hasArchive = Boolean(entryPath);
          const localUrl = localUrls.get(item.id);
          if (hasArchive) {
            expectedArchiveCount += 1;
            if (localUrl) matchedArchiveCount += 1;
          }

          const isSignature = item.evidenceType === "RECIPIENT_SIGNATURE";
          const src = localUrl ?? item.signedUrl ?? null;
          const source = localUrl ? "local-zip" : item.signedUrl ? "online" : hasArchive ? "local-zip" : undefined;
          const galleryItem: GalleryImageItem = {
            id: item.id,
            src,
            alt: item.originalFilename ?? (isSignature ? "Tanda tangan penerima" : "Foto bukti e-POD"),
            kind: isSignature ? "signature" : "photo",
            source,
            availability: src ? "ready" : "missing",
            caption: localUrl ? "ZIP Lokal" : item.signedUrl ? "Online" : "Belum tersedia",
          };

          if (isSignature) {
            if (!signature) signature = galleryItem;
          } else {
            photos.push(galleryItem);
          }
        }
        return { submission, photos, signature };
      });
      return { stop: stopEntry.stop, submissions };
    });

    return { stops, expectedArchiveCount, matchedArchiveCount };
  }, [detail, localUrls]);

  const viewerItems = useMemo(
    () =>
      detailView.stops
        .flatMap((entry) =>
          entry.submissions.flatMap((submission) => [
            ...submission.photos,
            ...(submission.signature ? [submission.signature] : []),
          ]),
        )
        .filter((item) => Boolean(item.src)),
    [detailView],
  );
  const viewerIndex = activePhotoId ? viewerItems.findIndex((item) => item.id === activePhotoId) : -1;
  const viewerItem = viewerIndex >= 0 ? viewerItems[viewerIndex] : null;

  const headerTask = detail?.taskNumber || detail?.taskId || summary?.taskNumber || summary?.taskId || "Detail Pengiriman";
  const headerDate = formatDateId(detail?.operationalDate ?? summary?.operationalDate ?? null);
  const headerPerson = detail?.assignedName || detail?.vendorDriverName || summary?.assignedName || summary?.vendorDriverName || "Petugas belum diisi";
  const headerRole = detail?.assignedRoleLabel ?? summary?.assignedRoleLabel ?? null;
  const headerPlate = detail?.licensePlate ?? summary?.licensePlate ?? null;
  const headerStatus = detail?.status ?? summary?.status ?? null;
  const statusCompleted = headerStatus?.toUpperCase() === "COMPLETED";

  useEffect(() => {
    if (!viewerItem) titleRef.current?.focus({ preventScroll: true });
  }, [viewerItem, detail?.id]);

  useEffect(() => {
    if (viewerItem) return;
    const frame = requestAnimationFrame(() => {
      if (bodyRef.current) bodyRef.current.scrollTop = detailScrollRef.current;
    });
    return () => cancelAnimationFrame(frame);
  }, [viewerItem]);

  const openPhoto = (evidenceId: string) => {
    detailScrollRef.current = bodyRef.current?.scrollTop ?? 0;
    setActivePhotoId(evidenceId);
  };

  const backToDetail = () => setActivePhotoId(null);

  const navigateViewer = (delta: number) => {
    if (!viewerItem || viewerItems.length === 0) return;
    const nextIndex = (viewerIndex + delta + viewerItems.length) % viewerItems.length;
    setActivePhotoId(viewerItems[nextIndex].id);
  };

  const totalSubmissions = detailView.stops.reduce((sum, entry) => sum + entry.submissions.length, 0);

  return (
    <Modal
      onClose={onClose}
      onEscape={viewerItem ? backToDetail : onClose}
      labelledBy={viewerItem ? viewerTitleId : titleId}
      panelClassName="h-[min(90dvh,860px)] max-w-5xl border-border"
    >
      <div className={viewerItem ? "hidden" : "flex min-h-0 flex-1 flex-col"}>
        <div className="h-1.5 shrink-0 bg-gradient-to-r from-primary via-blue-500 to-sky-400" />
        <ModalHeader
          titleId={titleId}
          titleRef={titleRef}
          leading={
            <button
              type="button"
              onClick={onClose}
              aria-label="Kembali ke hasil pencarian"
              className="mt-0.5 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="sm:hidden">Hasil</span>
              <span className="hidden sm:inline">Hasil Pencarian</span>
            </button>
          }
          eyebrow="Detail & Foto Arsip"
          badge={
            headerStatus ? (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-bold",
                  statusCompleted ? "bg-success-light text-success" : "bg-muted text-muted-foreground",
                )}
              >
                {headerStatus}
              </span>
            ) : undefined
          }
          title={headerTask}
          description={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="h-3 w-3" /> {headerDate}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {headerPerson}
                {headerRole ? ` (${headerRole})` : ""}
              </span>
              {headerPlate && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{headerPlate}</span>
                </>
              )}
            </span>
          }
          onClose={onClose}
        />

        <ModalBody ref={bodyRef}>
          <div className="space-y-4">
            {detail && (
              <LocalZipPanel
                openedZips={openedZips}
                loading={zipLoading}
                error={zipError}
                expectedArchiveCount={detailView.expectedArchiveCount}
                matchedArchiveCount={detailView.matchedArchiveCount}
                onOpenFiles={onOpenZipFiles}
                onRemoveZip={onRemoveZip}
                onClearZips={onClearZips}
              />
            )}

            {detailLoading && !detail ? (
              <div className="space-y-2.5" role="status" aria-live="polite">
                <span className="sr-only">Memuat detail arsip…</span>
                {Array.from({ length: 2 }, (_, index) => (
                  <div key={index} className="animate-pulse rounded-2xl border border-border bg-card p-4">
                    <div className="flex items-center gap-3">
                      <div className="h-8 w-8 rounded-xl bg-muted" />
                      <div className="space-y-1.5">
                        <div className="h-3.5 w-44 rounded bg-muted" />
                        <div className="h-3 w-64 max-w-[60vw] rounded bg-muted" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : detailError && !detail ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-danger/20 bg-danger/5 px-6 py-10 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-danger/10 text-danger">
                  <AlertTriangle className="h-6 w-6" />
                </span>
                <h3 className="mt-4 text-sm font-bold text-foreground">Gagal memuat detail arsip</h3>
                <p className="mt-1 max-w-md break-words text-xs leading-relaxed text-muted-foreground">
                  {detailError}
                </p>
                <Button size="sm" variant="outline" onClick={onRetryDetail} disabled={detailLoading} className="mt-4">
                  <RefreshCw className={cn("h-3.5 w-3.5", detailLoading && "animate-spin")} /> Coba lagi
                </Button>
              </div>
            ) : !detail ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card px-6 py-10 text-center text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
                <p className="text-xs">Memuat detail pengiriman…</p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 font-semibold text-primary">
                    <FileSearch className="h-3 w-3" /> {detail.stops.length} titik
                  </span>
                  <span className="rounded-full bg-muted px-2.5 py-1 font-semibold text-foreground">
                    {totalSubmissions} versi bukti
                  </span>
                  {detailView.expectedArchiveCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-semibold text-foreground">
                      <ShieldCheck className="h-3 w-3 text-success" /> {detailView.matchedArchiveCount}/
                      {detailView.expectedArchiveCount} bukti arsip tersedia
                    </span>
                  )}
                </div>

                {detailView.stops.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-border bg-card p-6 text-center text-xs text-muted-foreground">
                    Pengiriman ini belum memiliki titik pengiriman.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {detailView.stops.map((entry, index) => (
                      <EpodStopEvidence
                        key={`${assignmentId}-${entry.stop.id}`}
                        stop={entry.stop}
                        submissions={entry.submissions}
                        onSelectEvidence={(item) => openPhoto(item.id)}
                        defaultOpen={index === 0}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </ModalBody>
      </div>

      {viewerItem && (
        <ImageViewer
          titleId={viewerTitleId}
          item={viewerItem}
          index={viewerIndex}
          total={viewerItems.length}
          title={headerTask}
          subtitle={`${headerDate} · ${headerPerson}${headerPlate ? ` · ${headerPlate}` : ""}`}
          onBack={backToDetail}
          onClose={onClose}
          onPrevious={() => navigateViewer(-1)}
          onNext={() => navigateViewer(1)}
        />
      )}
    </Modal>
  );
}
