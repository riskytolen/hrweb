"use client";

import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock3,
  FileImage,
  History,
  Info,
  Lock,
  RotateCcw,
  Send,
  Truck,
} from "lucide-react";
import Modal from "@/components/ui/Modal";
import ModalHeader from "@/components/ui/ModalHeader";
import ModalBody from "@/components/ui/ModalBody";
import ModalFooter from "@/components/ui/ModalFooter";
import Button from "@/components/ui/Button";
import FormField from "@/components/ui/FormField";
import { Input, Textarea } from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import DateTimePicker from "@/components/ui/DateTimePicker";
import FileDropzone from "@/components/ui/FileDropzone";
import DeliveryStatusBadge, {
  DELIVERY_STATUS_META,
} from "@/components/finance/DeliveryStatusBadge";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  DELIVERY_BUCKET,
  DELIVERY_METHODS,
  DELIVERY_STATUSES,
  deliveryPhotoError,
  deliveryPhotoUrl,
  type InvoiceDelivery,
  type DeliveryEvent,
} from "@/lib/finance-delivery";

function localTime(value?: string) {
  const d = value ? new Date(value) : new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function formatHistoryDate(value: string) {
  return new Date(value).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface InvoiceDeliveryModalProps {
  invoiceId: number;
  invoiceNo: string;
  current?: InvoiceDelivery;
  initialStatus?: InvoiceDelivery["status"];
  onClose: () => void;
  onSaved: () => void;
}

export default function InvoiceDeliveryModal({
  invoiceId,
  invoiceNo,
  current,
  initialStatus,
  onClose,
  onSaved,
}: InvoiceDeliveryModalProps) {
  const { getPermissionLevel, user } = useAuth();
  const level = getPermissionLevel("finance");
  const writable = level === "edit" || (level === "input" && current?.status !== "Terkirim");
  const baseId = useId();
  const titleId = useId();

  const [next, setNext] = useState(false);
  const [status, setStatus] = useState<InvoiceDelivery["status"]>(
    initialStatus ?? current?.status ?? "Pending",
  );
  const [sentAt, setSentAt] = useState(localTime(current?.sent_at));
  const [method, setMethod] = useState(current?.method ?? "Tim JAMS");
  const [sender, setSender] = useState(current?.sender ?? "");
  const [recipient, setRecipient] = useState(current?.recipient ?? "");
  const [notes, setNotes] = useState(current?.notes ?? "");
  const [photo, setPhoto] = useState(current?.proof_path ?? null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [events, setEvents] = useState<DeliveryEvent[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const requestId = useRef<string | null>(null);
  const saving = useRef(false);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      setHistoryLoading(true);
      setHistoryError("");
      const { data: deliveries, error: de } = await supabase
        .from("finance_invoice_deliveries")
        .select("id")
        .eq("invoice_id", invoiceId);
      if (!active) return;
      if (de) {
        setHistoryError(de.message);
        setHistoryLoading(false);
        return;
      }
      if (!deliveries?.length) {
        setEvents([]);
        setHistoryLoading(false);
        return;
      }
      const result: DeliveryEvent[] = [];
      for (let start = 0; ; start += 1000) {
        const { data, error: he } = await supabase
          .from("finance_invoice_delivery_events")
          .select("*")
          .in("delivery_id", deliveries.map((d) => d.id))
          .order("id", { ascending: false })
          .range(start, start + 999);
        if (!active) return;
        if (he) {
          setHistoryError(he.message);
          setHistoryLoading(false);
          return;
        }
        result.push(...(data as DeliveryEvent[]));
        if (data.length < 1000) break;
      }
      if (active) {
        setEvents(result);
        setHistoryLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [invoiceId]);

  useEffect(() => {
    if (!preview) return;
    previewRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [preview]);

  async function save() {
    if (saving.current || !writable || !user) return;
    if (!sentAt || !sender.trim()) {
      setError("Tanggal dan pengirim wajib diisi.");
      return;
    }
    if (status === "Terkirim" && (!recipient.trim() || (!photo && !file))) {
      setError("Nama penerima dan foto bukti wajib diisi.");
      return;
    }
    if ((status === "Ditolak" || status === "Revisi") && !notes.trim()) {
      setError("Alasan wajib diisi.");
      return;
    }
    if (file && deliveryPhotoError(file)) {
      setError(deliveryPhotoError(file)!);
      return;
    }
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      let path = photo;
      if (file) {
        const ext = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
        path = `${user.id}/${invoiceId}/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from(DELIVERY_BUCKET)
          .upload(path, file, { upsert: false });
        if (uploadError) throw uploadError;
        setPhoto(path);
        setFile(null);
      }
      requestId.current ??= crypto.randomUUID();
      const { error: saveError } = await supabase.rpc("save_finance_invoice_delivery", {
        p_invoice_id: invoiceId,
        p_expected_version: current?.version ?? 0,
        p_expected_attempt: current?.attempt ?? 0,
        p_new_attempt: next,
        p_request_id: requestId.current,
        p_data: {
          status,
          sent_at: new Date(sentAt).toISOString(),
          method,
          sender,
          recipient,
          notes,
          proof_path: path,
        },
      });
      if (saveError) throw saveError;
      onSaved();
      onClose();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : ((e as { message?: string }).message ?? "Gagal menyimpan pengiriman."),
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function nextAttempt() {
    setNext(true);
    setStatus("Pending");
    setSentAt(localTime());
    setRecipient("");
    setPhoto(null);
    setFile(null);
    setNotes("");
    setPreview(null);
    setError("");
  }

  async function showPhoto(path: string) {
    try {
      setPreview(await deliveryPhotoUrl(path));
    } catch {
      setError("Gagal membuka foto bukti.");
    }
  }

  const attemptNo = (current?.attempt ?? 1) + (next ? 1 : 0);
  const canStartNext =
    writable && !next && (current?.status === "Ditolak" || current?.status === "Revisi");
  const statusOptions = DELIVERY_STATUSES.map((value) => ({
    value,
    label: DELIVERY_STATUS_META[value].label,
    color: DELIVERY_STATUS_META[value].color,
  }));
  const methodOptions = DELIVERY_METHODS.map((value) => ({ value, label: value }));
  const reasonRequired = status === "Ditolak" || status === "Revisi";

  const closeModal = () => {
    if (busy) return;
    onClose();
  };

  return (
    <Modal
      onClose={closeModal}
      onEscape={preview ? () => setPreview(null) : closeModal}
      labelledBy={titleId}
      panelClassName="max-w-4xl border-border/70"
    >
      <div className="h-1.5 shrink-0 bg-gradient-to-r from-primary via-blue-500 to-sky-400" />

      <ModalHeader
        titleId={titleId}
        eyebrow="Pengiriman Invoice"
        title={invoiceNo}
        badge={<DeliveryStatusBadge status={status} />}
        description={`Pengiriman ke-${attemptNo} • ${
          writable ? "Lengkapi data pengiriman dan bukti penerimaan" : "Mode baca, data pengiriman terkunci"
        }`}
        leading={
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-blue-600 text-white shadow-lg shadow-primary/25">
            <Truck className="h-5 w-5" />
          </span>
        }
        onClose={closeModal}
        closeDisabled={busy}
      />

      <ModalBody className="bg-muted/20">
        <div className="space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-danger/25 bg-danger-light/70 px-4 py-3 text-sm font-medium text-danger"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="leading-relaxed">{error}</p>
            </div>
          )}

          {canStartNext && (
            <div className="flex flex-col gap-3 rounded-2xl border border-warning/30 bg-warning-light/60 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-warning/15 text-warning">
                  <RotateCcw className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-bold text-foreground">
                    Pengiriman sebelumnya {current?.status}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    Buat pengiriman berikutnya untuk mencatat percobaan pengiriman baru.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={nextAttempt}
                icon={ArrowRight}
                iconPosition="right"
                className="shrink-0"
              >
                Buat Pengiriman Berikutnya
              </Button>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_288px] lg:items-start">
            <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
              <div className="mb-4 flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Send className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-foreground">Informasi Pengiriman</h3>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Status, jadwal, pengirim, penerima, dan bukti pengiriman.
                  </p>
                </div>
              </div>

              <fieldset disabled={!writable || busy} className="space-y-4">
                <legend className="sr-only">Form pengiriman invoice</legend>

                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Status" required htmlFor={`${baseId}-status`}>
                    <Select
                      id={`${baseId}-status`}
                      value={status}
                      onChange={(value) =>
                        setStatus(value as InvoiceDelivery["status"])
                      }
                      options={statusOptions}
                      portal
                      portalMinWidth={220}
                      disabled={!writable || busy}
                      ariaLabel="Status pengiriman"
                    />
                  </FormField>

                  <FormField
                    label="Tanggal & waktu pengiriman"
                    required
                    htmlFor={`${baseId}-sent-at`}
                  >
                    <DateTimePicker
                      id={`${baseId}-sent-at`}
                      value={sentAt}
                      onChange={setSentAt}
                      disabled={!writable || busy}
                      ariaLabel="Tanggal dan waktu pengiriman"
                      className="w-full"
                    />
                  </FormField>

                  <FormField label="Metode" htmlFor={`${baseId}-method`}>
                    <Select
                      id={`${baseId}-method`}
                      value={method}
                      onChange={setMethod}
                      options={methodOptions}
                      portal
                      portalMinWidth={220}
                      disabled={!writable || busy}
                      ariaLabel="Metode pengiriman"
                    />
                  </FormField>

                  <FormField
                    label="Nama pengirim / kurir"
                    required
                    htmlFor={`${baseId}-sender`}
                  >
                    <Input
                      id={`${baseId}-sender`}
                      maxLength={200}
                      value={sender}
                      onChange={(event) => setSender(event.target.value)}
                      placeholder="Nama pengirim atau kurir"
                      disabled={!writable || busy}
                    />
                  </FormField>

                  <FormField
                    label="Nama penerima"
                    required={status === "Terkirim"}
                    htmlFor={`${baseId}-recipient`}
                    className="sm:col-span-2"
                  >
                    <Input
                      id={`${baseId}-recipient`}
                      maxLength={200}
                      value={recipient}
                      onChange={(event) => setRecipient(event.target.value)}
                      placeholder="Nama penerima invoice"
                      disabled={!writable || busy}
                    />
                  </FormField>

                  <FormField
                    label="Foto bukti"
                    required={status === "Terkirim"}
                    className="sm:col-span-2"
                    hint="Format JPG, PNG, atau WebP. Ukuran maksimal 5 MB."
                  >
                    <FileDropzone
                      file={file}
                      onFileChange={(nextFile) => {
                        setFile(nextFile);
                        if (nextFile) setPreview(null);
                      }}
                      onError={(message) => setError(message)}
                      validate={deliveryPhotoError}
                      disabled={!writable || busy}
                      hint="JPG, PNG, WebP • maks. 5 MB"
                    />
                  </FormField>
                </div>

                {photo && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/20 bg-success/[0.04] px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2 text-xs text-foreground">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-success-light text-success">
                        <FileImage className="h-4 w-4" />
                      </span>
                      <span className="leading-snug">
                        Foto bukti tersimpan
                        {file && (
                          <span className="block text-[11px] text-muted-foreground">
                            Foto baru akan menggantikan foto ini saat disimpan.
                          </span>
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void showPhoto(photo)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-success-light px-2.5 py-1.5 text-[11px] font-semibold text-success transition-colors hover:bg-success/15"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Lihat foto
                    </button>
                  </div>
                )}

                <FormField
                  label="Catatan / alasan"
                  required={reasonRequired}
                  htmlFor={`${baseId}-notes`}
                  hint={
                    reasonRequired
                      ? "Wajib diisi saat status Ditolak atau Revisi."
                      : "Opsional, tampil pada riwayat pengiriman."
                  }
                >
                  <Textarea
                    id={`${baseId}-notes`}
                    rows={3}
                    maxLength={2000}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="Tambahkan catatan pengiriman atau alasan penolakan/revisi..."
                    disabled={!writable || busy}
                  />
                </FormField>
              </fieldset>

              {preview && (
                <div
                  ref={previewRef}
                  className="mt-4 rounded-2xl border border-border/80 bg-slate-950 p-2.5 shadow-inner"
                >
                  <div className="mb-2 flex items-center justify-between gap-2 px-1">
                    <p className="text-xs font-semibold text-slate-200">
                      Pratinjau foto bukti
                    </p>
                    <button
                      type="button"
                      onClick={() => setPreview(null)}
                      className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/15"
                    >
                      Tutup pratinjau
                    </button>
                  </div>
                  <Image
                    src={preview}
                    alt="Bukti penerimaan invoice"
                    width={1200}
                    height={900}
                    unoptimized
                    className="max-h-[55vh] w-full rounded-xl object-contain"
                  />
                </div>
              )}
            </section>

            <aside className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-light text-accent">
                    <History className="h-4 w-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">Riwayat</h3>
                    <p className="text-[11px] text-muted-foreground">Pengiriman</p>
                  </div>
                </div>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold tabular-nums text-muted-foreground">
                  {events.length}
                </span>
              </div>
              <p className="mb-3 text-[11px] leading-relaxed text-muted-foreground">
                Catatan perubahan pengiriman sebelumnya.
              </p>

              {historyError && (
                <div
                  role="alert"
                  className="rounded-xl border border-danger/20 bg-danger-light/70 p-3 text-xs leading-relaxed text-danger"
                >
                  Gagal memuat riwayat: {historyError}
                </div>
              )}

              {historyLoading ? (
                <div className="space-y-2.5">
                  {[0, 1].map((item) => (
                    <div key={item} className="h-24 animate-pulse rounded-xl bg-muted" />
                  ))}
                </div>
              ) : historyError ? null : events.length === 0 ? (
                <div className="flex flex-col items-center rounded-xl border border-dashed border-border bg-muted/20 px-3 py-6 text-center">
                  <History className="h-6 w-6 text-muted-foreground/60" />
                  <p className="mt-2 text-xs font-semibold text-foreground">
                    Belum ada riwayat
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                    Riwayat muncul setelah pengiriman disimpan.
                  </p>
                </div>
              ) : (
                <ol className="relative space-y-3 before:absolute before:bottom-3 before:left-4 before:top-3 before:w-px before:bg-border/80">
                  {events.map((event) => {
                    const meta = DELIVERY_STATUS_META[event.snapshot.status];
                    const StatusIcon = meta.icon;
                    return (
                      <li key={event.id} className="relative pl-10">
                        <span
                          className={cn(
                            "absolute left-0 top-0 z-10 flex h-8 w-8 items-center justify-center rounded-xl ring-4 ring-card",
                            meta.iconWrapClass,
                          )}
                        >
                          <StatusIcon className="h-3.5 w-3.5" />
                        </span>
                        <article className="rounded-xl border border-border/70 bg-muted/20 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <p className="text-xs font-bold text-foreground">
                              Ke-{event.snapshot.attempt}
                            </p>
                            <DeliveryStatusBadge status={event.snapshot.status} />
                          </div>
                          <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <Clock3 className="h-3 w-3 shrink-0" />
                            {formatHistoryDate(event.snapshot.sent_at)}
                          </p>
                          <div className="mt-2.5 space-y-1 text-xs leading-relaxed text-foreground">
                            <p>
                              <span className="text-muted-foreground">Metode:</span>{" "}
                              {event.snapshot.method}
                            </p>
                            <p>
                              <span className="text-muted-foreground">Pengirim:</span>{" "}
                              {event.snapshot.sender}
                            </p>
                            <p>
                              <span className="text-muted-foreground">Penerima:</span>{" "}
                              {event.snapshot.recipient || "—"}
                            </p>
                            {event.snapshot.notes && (
                              <p className="mt-1.5 whitespace-pre-wrap rounded-lg bg-card/80 px-2.5 py-2 text-[11px] text-muted-foreground">
                                {event.snapshot.notes}
                              </p>
                            )}
                            {event.snapshot.proof_path && (
                              <button
                                type="button"
                                onClick={() =>
                                  void showPhoto(event.snapshot.proof_path!)
                                }
                                className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-2.5 py-1.5 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/15"
                              >
                                <Camera className="h-3.5 w-3.5" />
                                Lihat foto bukti
                              </button>
                            )}
                          </div>
                          <p className="mt-2.5 border-t border-border/70 pt-2 text-[10px] leading-relaxed text-muted-foreground">
                            Dicatat oleh {event.actor_name} •{" "}
                            {formatHistoryDate(event.created_at)}
                          </p>
                        </article>
                      </li>
                    );
                  })}
                </ol>
              )}
            </aside>
          </div>
        </div>
      </ModalBody>

      <ModalFooter>
        <p className="flex items-center gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
          {writable ? (
            <>
              <Info className="h-3.5 w-3.5 shrink-0" />
              Setiap perubahan tercatat di riwayat pengiriman.
            </>
          ) : (
            <>
              <Lock className="h-3.5 w-3.5 shrink-0" />
              Mode baca. Pengiriman berstatus Terkirim tidak dapat diubah.
            </>
          )}
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={closeModal}
          >
            {writable ? "Batal" : "Tutup"}
          </Button>
          {writable && (
            <Button
              type="button"
              disabled={busy}
              onClick={() => void save()}
              icon={busy ? undefined : CheckCircle2}
            >
              {busy ? "Menyimpan…" : "Simpan Pengiriman"}
            </Button>
          )}
        </div>
      </ModalFooter>
    </Modal>
  );
}
