import { supabase, type DbPettyCashTransaction } from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import {
  PETTY_CASH_RECEIPT_BUCKET,
  buildReceiptPath,
  buildTransactionPayload,
  formatAmount,
  type TransactionDraft,
} from "@/lib/petty-cash";

interface SaveTransactionParams {
  /** Transaksi lama untuk mode koreksi; null untuk transaksi baru. */
  transaction?: {
    id: number;
    tanggal: string;
    category_id: number;
    bagian_id: number | null;
    unit: string | null;
    keterangan: string;
    cash_in: number;
    cash_out: number;
    receipt_path: string | null;
    receipt_name: string | null;
  } | null;
  draft: TransactionDraft;
  file: File | null;
  userId: string | null;
}

export interface SaveTransactionResult {
  data: DbPettyCashTransaction;
}

/**
 * Simpan transaksi Petty Cash beserta bukti dan jejak audit.
 * File yang sempat terunggah dibersihkan lagi bila penyimpanan baris gagal.
 */
export async function savePettyCashTransaction({
  transaction,
  draft,
  file,
  userId,
}: SaveTransactionParams): Promise<SaveTransactionResult> {
  let uploadedPath: string | null = null;
  try {
    let receiptPath = transaction?.receipt_path ?? null;
    let receiptName = transaction?.receipt_name ?? null;

    if (file) {
      uploadedPath = buildReceiptPath(file);
      const { error: uploadError } = await supabase.storage
        .from(PETTY_CASH_RECEIPT_BUCKET)
        .upload(uploadedPath, file, { upsert: false, contentType: file.type });
      if (uploadError) {
        throw new Error(`Gagal mengunggah bukti: ${uploadError.message}`);
      }
      receiptPath = uploadedPath;
      receiptName = file.name;
    }

    const payload = buildTransactionPayload({
      draft,
      receiptPath,
      receiptName,
      userId,
    });
    const cleanedKeterangan = payload.keterangan;
    const isIncome = draft.type === "income";

    if (transaction) {
      const { data, error } = await supabase
        .from("petty_cash_transactions")
        .update(payload)
        .eq("id", transaction.id)
        .eq("status", "Aktif")
        .select("*")
        .single();
      if (error) throw new Error(error.message);
      if (!data) throw new Error("Transaksi sudah berubah atau dibatalkan.");

      await logAudit({
        supabase,
        action: "update",
        entityType: "petty_cash_transactions",
        entityId: transaction.id,
        entityLabel: `${formatAmount(draft.amount)}${
          cleanedKeterangan ? ` — ${cleanedKeterangan.slice(0, 60)}` : ""
        }`,
        oldData: {
          tanggal: transaction.tanggal,
          category_id: transaction.category_id,
          bagian_id: transaction.bagian_id,
          unit: transaction.unit,
          keterangan: transaction.keterangan,
          cash_in: transaction.cash_in,
          cash_out: transaction.cash_out,
          receipt_path: transaction.receipt_path,
        },
        newData: payload,
      });

      return { data: data as DbPettyCashTransaction };
    }

    const { data, error } = await supabase
      .from("petty_cash_transactions")
      .insert({
        ...payload,
        created_by: userId,
        status: "Aktif",
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    if (!data) throw new Error("Transaksi tidak tersimpan.");

    await logAudit({
      supabase,
      action: "create",
      entityType: "petty_cash_transactions",
      entityId: data.id,
      entityLabel: `${isIncome ? "Top-up" : "Pengeluaran"} ${formatAmount(draft.amount)}${
        cleanedKeterangan ? ` — ${cleanedKeterangan.slice(0, 60)}` : ""
      }`,
      newData: {
        ...payload,
        status: "Aktif",
      },
    });

    return { data: data as DbPettyCashTransaction };
  } catch (error) {
    if (uploadedPath) {
      await supabase.storage.from(PETTY_CASH_RECEIPT_BUCKET).remove([uploadedPath]);
    }
    throw error;
  }
}
