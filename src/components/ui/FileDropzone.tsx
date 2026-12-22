"use client";

import { useEffect, useRef, useState } from "react";
import { FileImage, UploadCloud, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface FileDropzoneProps {
  file: File | null;
  onFileChange: (file: File | null) => void;
  onError?: (message: string) => void;
  validate?: (file: File) => string | null;
  accept?: string;
  disabled?: boolean;
  hint?: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function FileDropzone({
  file,
  onFileChange,
  onError,
  validate,
  accept = "image/jpeg,image/png,image/webp",
  disabled = false,
  hint,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file || !file.type.startsWith("image/")) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleCandidate = (candidate: File | null) => {
    if (!candidate || disabled) return;
    const message = validate?.(candidate) ?? null;
    if (message) {
      onError?.(message);
      return;
    }
    onError?.("");
    onFileChange(candidate);
  };

  const openPicker = () => {
    if (!disabled) inputRef.current?.click();
  };

  const clearFile = () => {
    onFileChange(null);
    onError?.("");
    if (inputRef.current) inputRef.current.value = "";
  };

  const hiddenInput = (
    <input
      ref={inputRef}
      type="file"
      accept={accept}
      tabIndex={-1}
      disabled={disabled}
      className="sr-only"
      onChange={(event) => {
        const candidate = event.target.files?.[0] ?? null;
        handleCandidate(candidate);
        event.target.value = "";
      }}
    />
  );

  if (file) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-border/80 bg-card p-3 shadow-sm">
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt="Pratinjau foto bukti"
            className="h-16 w-16 shrink-0 rounded-xl object-cover ring-1 ring-border"
          />
        ) : (
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <FileImage className="h-6 w-6" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{file.name}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {formatFileSize(file.size)} • siap diunggah
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={disabled}
            onClick={openPicker}
            className="rounded-lg border border-border/80 px-2.5 py-1.5 text-[11px] font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary disabled:pointer-events-none disabled:opacity-50"
          >
            Ganti
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={clearFile}
            aria-label="Hapus file dipilih"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-danger-light hover:text-danger disabled:pointer-events-none disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {hiddenInput}
      </div>
    );
  }

  return (
    <div
      onDragEnter={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        handleCandidate(event.dataTransfer.files?.[0] ?? null);
      }}
      className={cn(
        "rounded-2xl border border-dashed px-4 py-5 text-center transition-colors",
        dragging
          ? "border-primary bg-primary/[0.06]"
          : disabled
            ? "border-border bg-muted/20 opacity-60"
            : "border-border bg-muted/20 hover:border-primary/40 hover:bg-primary/[0.03]",
        disabled && "cursor-not-allowed",
      )}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={openPicker}
        className="group flex w-full flex-col items-center gap-1.5 text-center outline-none disabled:cursor-not-allowed"
      >
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary transition-transform group-hover:-translate-y-0.5 group-focus-visible:ring-4 group-focus-visible:ring-primary/15">
          <UploadCloud className="h-5 w-5" />
        </span>
        <span className="text-xs font-semibold text-foreground">
          Pilih foto bukti{" "}
          <span className="font-normal text-muted-foreground">atau seret ke sini</span>
        </span>
        {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
      </button>
      {hiddenInput}
    </div>
  );
}
