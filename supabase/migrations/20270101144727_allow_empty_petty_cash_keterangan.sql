-- Keterangan transaksi Petty Cash bersifat opsional. Kolom tetap NOT NULL dan
-- transaksi kosong disimpan sebagai string kosong dari formulir.
alter table public.petty_cash_transactions
  drop constraint if exists petty_cash_transactions_keterangan_check;
