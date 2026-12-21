"use client";

import { useId, type ReactNode } from "react";
import { AlertTriangle, Check, CheckCircle2, X, type LucideIcon } from "lucide-react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";

interface NoticeModalProps {
  title: string;
  message: ReactNode;
  onClose: () => void;
  tone?: "success" | "danger";
  badge?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionIcon?: LucideIcon;
  secondaryLabel?: string;
  onSecondary?: () => void;
}

export default function NoticeModal({
  title,
  message,
  onClose,
  tone = "success",
  badge,
  actionLabel = "Mengerti",
  onAction,
  actionIcon,
  secondaryLabel,
  onSecondary,
}: NoticeModalProps) {
  const titleId = useId();
  const messageId = useId();
  const isDanger = tone === "danger";
  const displayBadge = badge ?? (isDanger ? "Gagal" : "Berhasil");
  const Icon = isDanger ? AlertTriangle : Check;
  const ActionIcon = actionIcon ?? (isDanger ? undefined : Check);

  return (
    <Modal
      onClose={onClose}
      labelledBy={titleId}
      describedBy={messageId}
      panelClassName={isDanger ? "max-w-sm border-danger/25" : "max-w-sm border-success/25"}
    >
      <div
        className={
          isDanger
            ? "h-1.5 shrink-0 bg-gradient-to-r from-rose-400 via-danger to-orange-500"
            : "h-1.5 shrink-0 bg-gradient-to-r from-emerald-400 via-success to-teal-500"
        }
      />
      <div
        className={
          isDanger
            ? "pointer-events-none absolute -right-12 -top-10 h-40 w-40 rounded-full bg-danger/10 blur-2xl"
            : "pointer-events-none absolute -right-12 -top-10 h-40 w-40 rounded-full bg-success/10 blur-2xl"
        }
      />
      <div
        className={
          isDanger
            ? "pointer-events-none absolute -bottom-16 -left-14 h-40 w-40 rounded-full bg-warning/5 blur-2xl"
            : "pointer-events-none absolute -bottom-16 -left-14 h-40 w-40 rounded-full bg-primary/5 blur-2xl"
        }
      />

      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup notifikasi"
        className="absolute right-4 top-5 z-20 flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>

      <div className="relative min-h-0 overflow-y-auto px-6 pb-6 pt-8 text-center">
        <div className="relative mx-auto flex h-20 w-20 items-center justify-center">
          <span
            className={
              isDanger
                ? "absolute inset-0 rotate-6 rounded-[24px] border border-danger/20 bg-danger/5"
                : "absolute inset-0 rotate-6 rounded-[24px] border border-success/20 bg-success/5"
            }
          />
          <span
            className={
              isDanger
                ? "absolute -right-3 -top-1 h-2 w-2 rounded-full bg-danger/60"
                : "absolute -right-3 -top-1 h-2 w-2 rounded-full bg-success/60"
            }
          />
          <span
            className={
              isDanger
                ? "absolute -left-4 bottom-2 h-1.5 w-1.5 rounded-full bg-warning/50"
                : "absolute -left-4 bottom-2 h-1.5 w-1.5 rounded-full bg-primary/40"
            }
          />
          <span
            className={
              isDanger
                ? "relative flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-400 via-danger to-orange-500 text-white shadow-xl shadow-rose-500/30"
                : "relative flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 via-emerald-500 to-teal-600 text-white shadow-xl shadow-emerald-500/30"
            }
          >
            <Icon className="h-8 w-8" strokeWidth={isDanger ? 2.4 : 3} />
          </span>
        </div>

        <span
          className={
            isDanger
              ? "mt-5 inline-flex items-center gap-1.5 rounded-full bg-danger-light px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-danger"
              : "mt-5 inline-flex items-center gap-1.5 rounded-full bg-success-light px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-success"
          }
        >
          {isDanger ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />} {displayBadge}
        </span>
        <h2 id={titleId} className="mt-2.5 text-xl font-bold tracking-tight text-foreground">
          {title}
        </h2>
        <p id={messageId} className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {message}
        </p>

        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          {secondaryLabel && (
            <Button
              type="button"
              variant="outline"
              onClick={onSecondary ?? onClose}
              className="w-full sm:flex-1"
            >
              {secondaryLabel}
            </Button>
          )}
          <Button
            type="button"
            variant={isDanger ? "danger" : "success"}
            icon={ActionIcon}
            onClick={onAction ?? onClose}
            className="w-full sm:flex-1"
          >
            {actionLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
