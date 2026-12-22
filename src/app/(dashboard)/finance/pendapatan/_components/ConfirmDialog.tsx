"use client";

import { useId, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";

interface ConfirmDialogProps {
  title: string;
  description: ReactNode;
  busy?: boolean;
  busyLabel?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function ConfirmDialog({
  title,
  description,
  busy = false,
  busyLabel = "Menghapus...",
  confirmLabel = "Hapus",
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const titleId = useId();

  return (
    <Modal
      onClose={() => {
        if (!busy) onCancel();
      }}
      labelledBy={titleId}
      panelClassName="max-w-sm border-border/70"
    >
      <div className="p-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-light text-danger">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h2 id={titleId} className="mt-4 text-base font-bold text-foreground">
          {title}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
        <div className="mt-6 flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={onCancel}
            disabled={busy}
          >
            Batal
          </Button>
          <Button
            type="button"
            variant="danger"
            size="sm"
            className="flex-1"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? busyLabel : confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
