-- Petty Cash v2 — struktur kategori/divisi, integritas transaksi, bukti,
-- dan RLS yang mengikuti permission `petty-cash`.
--
-- Tabel lama dipertahankan namanya agar modul lain tidak terdampak.
-- Seluruh tabel Petty Cash kosong saat migrasi ini diterapkan.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Kategori: kelompok + subkelompok
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.petty_cash_categories
  add column if not exists grup text not null default 'GA',
  add column if not exists subgrup text;

update public.petty_cash_categories set grup = 'GA' where grup is null;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Transaksi: soft-void, bukti, audit user, dan batasan nominal
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.petty_cash_transactions
  add column if not exists status text not null default 'Aktif',
  add column if not exists void_reason text,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id) on delete set null,
  add column if not exists receipt_path text,
  add column if not exists receipt_name text,
  add column if not exists updated_by uuid references auth.users(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'petty_cash_transactions_status_check'
      and conrelid = 'public.petty_cash_transactions'::regclass
  ) then
    alter table public.petty_cash_transactions
      add constraint petty_cash_transactions_status_check
      check (status in ('Aktif', 'Dibatalkan'));
  end if;

  -- Satu transaksi hanya bergerak ke satu arah dan nominalnya harus > 0.
  if not exists (
    select 1 from pg_constraint
    where conname = 'petty_cash_transactions_amount_direction_check'
      and conrelid = 'public.petty_cash_transactions'::regclass
  ) then
    alter table public.petty_cash_transactions
      add constraint petty_cash_transactions_amount_direction_check
      check ((cash_in > 0 and cash_out = 0) or (cash_out > 0 and cash_in = 0));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'petty_cash_transactions_keterangan_check'
      and conrelid = 'public.petty_cash_transactions'::regclass
  ) then
    alter table public.petty_cash_transactions
      add constraint petty_cash_transactions_keterangan_check
      check (char_length(btrim(keterangan)) > 0);
  end if;
end $$;

create index if not exists idx_pct_status on public.petty_cash_transactions (status);
create index if not exists idx_pct_tanggal_id on public.petty_cash_transactions (tanggal, id);
create index if not exists idx_pcc_grup on public.petty_cash_categories (grup, urutan);

-- Arah kas harus sesuai tipe kategori.
create or replace function public.petty_cash_validate_transaction()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_type text;
begin
  select type into v_type
  from public.petty_cash_categories
  where id = new.category_id;

  if v_type is null then
    raise exception 'Kategori Petty Cash tidak ditemukan.';
  end if;

  if new.cash_in > 0 and v_type not in ('income', 'both') then
    raise exception 'Kategori ini tidak dapat digunakan untuk uang masuk.';
  end if;

  if new.cash_out > 0 and v_type not in ('expense', 'both') then
    raise exception 'Kategori ini tidak dapat digunakan untuk uang keluar.';
  end if;

  return new;
end;
$$;

revoke all on function public.petty_cash_validate_transaction() from public, anon, authenticated;

drop trigger if exists trg_petty_cash_validate_transaction on public.petty_cash_transactions;
create trigger trg_petty_cash_validate_transaction
  before insert or update of category_id, cash_in, cash_out
  on public.petty_cash_transactions
  for each row execute function public.petty_cash_validate_transaction();

create or replace function public.petty_cash_touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.petty_cash_touch_updated_at() from public, anon, authenticated;

drop trigger if exists trg_petty_cash_transactions_updated_at on public.petty_cash_transactions;
create trigger trg_petty_cash_transactions_updated_at
  before update on public.petty_cash_transactions
  for each row execute function public.petty_cash_touch_updated_at();

drop trigger if exists trg_petty_cash_settings_updated_at on public.petty_cash_settings;
create trigger trg_petty_cash_settings_updated_at
  before update on public.petty_cash_settings
  for each row execute function public.petty_cash_touch_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. RLS berbasis permission modul
-- ─────────────────────────────────────────────────────────────────────────────
drop policy if exists "Allow all for authenticated" on public.petty_cash_transactions;
drop policy if exists "Allow all for authenticated" on public.petty_cash_categories;
drop policy if exists "Allow all for authenticated" on public.petty_cash_bagians;
drop policy if exists "Allow all for authenticated" on public.petty_cash_units;
drop policy if exists "Allow all for authenticated" on public.petty_cash_settings;

drop policy if exists petty_cash_transactions_select on public.petty_cash_transactions;
drop policy if exists petty_cash_transactions_insert on public.petty_cash_transactions;
drop policy if exists petty_cash_transactions_update on public.petty_cash_transactions;
drop policy if exists petty_cash_transactions_delete on public.petty_cash_transactions;

create policy petty_cash_transactions_select
  on public.petty_cash_transactions for select to authenticated
  using (public.has_app_permission('petty-cash', true));

create policy petty_cash_transactions_insert
  on public.petty_cash_transactions for insert to authenticated
  with check (
    public.has_app_permission('petty-cash')
    or public.has_app_permission('petty-cash.input')
  );

create policy petty_cash_transactions_update
  on public.petty_cash_transactions for update to authenticated
  using (public.has_app_permission('petty-cash'))
  with check (public.has_app_permission('petty-cash'));

create policy petty_cash_transactions_delete
  on public.petty_cash_transactions for delete to authenticated
  using (public.has_app_permission('petty-cash'));

-- Tabel master: baca untuk view/input/edit; tulis hanya untuk izin edit penuh.
drop policy if exists petty_cash_categories_select on public.petty_cash_categories;
drop policy if exists petty_cash_categories_write on public.petty_cash_categories;
drop policy if exists petty_cash_categories_insert on public.petty_cash_categories;
drop policy if exists petty_cash_categories_update on public.petty_cash_categories;
drop policy if exists petty_cash_categories_delete on public.petty_cash_categories;
create policy petty_cash_categories_select
  on public.petty_cash_categories for select to authenticated
  using (public.has_app_permission('petty-cash', true));
create policy petty_cash_categories_insert
  on public.petty_cash_categories for insert to authenticated
  with check (public.has_app_permission('petty-cash'));
create policy petty_cash_categories_update
  on public.petty_cash_categories for update to authenticated
  using (public.has_app_permission('petty-cash'))
  with check (public.has_app_permission('petty-cash'));
create policy petty_cash_categories_delete
  on public.petty_cash_categories for delete to authenticated
  using (public.has_app_permission('petty-cash'));

drop policy if exists petty_cash_bagians_select on public.petty_cash_bagians;
drop policy if exists petty_cash_bagians_write on public.petty_cash_bagians;
drop policy if exists petty_cash_bagians_insert on public.petty_cash_bagians;
drop policy if exists petty_cash_bagians_update on public.petty_cash_bagians;
drop policy if exists petty_cash_bagians_delete on public.petty_cash_bagians;
create policy petty_cash_bagians_select
  on public.petty_cash_bagians for select to authenticated
  using (public.has_app_permission('petty-cash', true));
create policy petty_cash_bagians_insert
  on public.petty_cash_bagians for insert to authenticated
  with check (public.has_app_permission('petty-cash'));
create policy petty_cash_bagians_update
  on public.petty_cash_bagians for update to authenticated
  using (public.has_app_permission('petty-cash'))
  with check (public.has_app_permission('petty-cash'));
create policy petty_cash_bagians_delete
  on public.petty_cash_bagians for delete to authenticated
  using (public.has_app_permission('petty-cash'));

drop policy if exists petty_cash_units_select on public.petty_cash_units;
drop policy if exists petty_cash_units_write on public.petty_cash_units;
drop policy if exists petty_cash_units_insert on public.petty_cash_units;
drop policy if exists petty_cash_units_update on public.petty_cash_units;
drop policy if exists petty_cash_units_delete on public.petty_cash_units;
create policy petty_cash_units_select
  on public.petty_cash_units for select to authenticated
  using (public.has_app_permission('petty-cash', true));
create policy petty_cash_units_insert
  on public.petty_cash_units for insert to authenticated
  with check (public.has_app_permission('petty-cash'));
create policy petty_cash_units_update
  on public.petty_cash_units for update to authenticated
  using (public.has_app_permission('petty-cash'))
  with check (public.has_app_permission('petty-cash'));
create policy petty_cash_units_delete
  on public.petty_cash_units for delete to authenticated
  using (public.has_app_permission('petty-cash'));

drop policy if exists petty_cash_settings_select on public.petty_cash_settings;
drop policy if exists petty_cash_settings_write on public.petty_cash_settings;
drop policy if exists petty_cash_settings_insert on public.petty_cash_settings;
drop policy if exists petty_cash_settings_update on public.petty_cash_settings;
drop policy if exists petty_cash_settings_delete on public.petty_cash_settings;
create policy petty_cash_settings_select
  on public.petty_cash_settings for select to authenticated
  using (public.has_app_permission('petty-cash', true));
create policy petty_cash_settings_insert
  on public.petty_cash_settings for insert to authenticated
  with check (public.has_app_permission('petty-cash'));
create policy petty_cash_settings_update
  on public.petty_cash_settings for update to authenticated
  using (public.has_app_permission('petty-cash'))
  with check (public.has_app_permission('petty-cash'));
create policy petty_cash_settings_delete
  on public.petty_cash_settings for delete to authenticated
  using (public.has_app_permission('petty-cash'));

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Seed kategori sesuai DATA BARU PATTY CASH
-- ─────────────────────────────────────────────────────────────────────────────
insert into public.petty_cash_categories (nama, grup, subgrup, type, color, urutan, status)
values
  ('BBM', 'KATEGORI 1', '1A', 'expense', '#0f766e', 1, 'Aktif'),
  ('TOLL', 'KATEGORI 1', '1A', 'expense', '#0f766e', 2, 'Aktif'),
  ('PARKIR', 'KATEGORI 1', '1A', 'expense', '#0f766e', 3, 'Aktif'),
  ('RETRIBUSI DLL', 'KATEGORI 1', '1A', 'expense', '#0f766e', 4, 'Aktif'),
  ('UANG MAKAN', 'KATEGORI 1', '1B', 'expense', '#0d9488', 5, 'Aktif'),
  ('FEE', 'KATEGORI 1', '1B', 'expense', '#0d9488', 6, 'Aktif'),
  ('UANG JALAN', 'KATEGORI 1', '1B', 'expense', '#0d9488', 7, 'Aktif'),
  ('KREDIT MOBIL DLL', 'ANGSURAN', null, 'expense', '#b45309', 8, 'Aktif'),
  ('HUTANG', 'ANGSURAN', null, 'expense', '#b45309', 9, 'Aktif'),
  ('KREDIT YG DI LUAR MOBIL/UNIT', 'ANGSURAN', null, 'expense', '#b45309', 10, 'Aktif'),
  ('PEMBAYARAN VENDOR', 'VENDOR', null, 'expense', '#1d4ed8', 11, 'Aktif'),
  ('PEMBAYARAN KONTRAKAN', 'GA', null, 'expense', '#6d28d9', 12, 'Aktif'),
  ('ATK', 'GA', null, 'expense', '#6d28d9', 13, 'Aktif'),
  ('LISTRIK', 'GA', null, 'expense', '#6d28d9', 14, 'Aktif'),
  ('IURAN AIR & SAMPAH', 'GA', null, 'expense', '#6d28d9', 15, 'Aktif'),
  ('IURAN LINGKUNGAN', 'GA', null, 'expense', '#6d28d9', 16, 'Aktif'),
  ('KEBUTUHAN CURUG DAN CINANGKA', 'GA', null, 'expense', '#6d28d9', 17, 'Aktif'),
  ('WIFI', 'GA', null, 'expense', '#6d28d9', 18, 'Aktif'),
  ('BIAYA TAK TERDUGA', 'GA', null, 'expense', '#6d28d9', 19, 'Aktif'),
  ('ENTERTAIN', 'GA', null, 'expense', '#6d28d9', 20, 'Aktif'),
  ('OPERASIONAL MEETING', 'GA', null, 'expense', '#6d28d9', 21, 'Aktif'),
  ('PROPOSAL LINGKUNGAN', 'GA', null, 'expense', '#6d28d9', 22, 'Aktif'),
  ('MENINGGAL DUNIA (KELUARGA INTI / KELUARGA BESAR)', 'CSR', null, 'expense', '#be123c', 23, 'Aktif'),
  ('KECELAKAAN BESAR', 'CSR', null, 'expense', '#be123c', 24, 'Aktif'),
  ('KECELAKAAN KECIL', 'CSR', null, 'expense', '#be123c', 25, 'Aktif'),
  ('DANA SOSIAL (LINGKUNGAN WILAYAH)', 'CSR', null, 'expense', '#be123c', 26, 'Aktif'),
  ('TOP-UP', 'PEMASUKAN', null, 'income', '#15803d', 27, 'Aktif')
on conflict (nama) do update set
  grup = excluded.grup,
  subgrup = excluded.subgrup,
  type = excluded.type,
  color = excluded.color,
  urutan = excluded.urutan,
  status = excluded.status;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Seed divisi sesuai DATA BARU PATTY CASH
-- ─────────────────────────────────────────────────────────────────────────────
insert into public.petty_cash_bagians (nama, urutan, status)
values
  ('CP SUKA', 1, 'Aktif'),
  ('HYBRID', 2, 'Aktif'),
  ('GUDANG', 3, 'Aktif'),
  ('RAGAM', 4, 'Aktif'),
  ('RKF', 5, 'Aktif'),
  ('MAINTAINANCE', 6, 'Aktif'),
  ('MARKETING', 7, 'Aktif'),
  ('MENGUI', 8, 'Aktif'),
  ('SANGRAY', 9, 'Aktif'),
  ('MAKA GRUP', 10, 'Aktif'),
  ('VENDOR', 11, 'Aktif')
on conflict (nama) do update set
  urutan = excluded.urutan,
  status = excluded.status;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Pengaturan awal
-- ─────────────────────────────────────────────────────────────────────────────
insert into public.petty_cash_settings (id, initial_balance, low_balance_threshold, catatan)
values (1, 0, 1000000, 'Saldo awal buku kas Petty Cash')
on conflict (id) do nothing;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Bukti transaksi (private bucket + akses sesuai permission)
-- ─────────────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'petty-cash-receipts',
  'petty-cash-receipts',
  false,
  5242880,
  array['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];

drop policy if exists petty_cash_receipts_select on storage.objects;
drop policy if exists petty_cash_receipts_insert on storage.objects;
drop policy if exists petty_cash_receipts_update on storage.objects;
drop policy if exists petty_cash_receipts_delete on storage.objects;

create policy petty_cash_receipts_select
  on storage.objects for select to authenticated
  using (bucket_id = 'petty-cash-receipts' and public.has_app_permission('petty-cash', true));

create policy petty_cash_receipts_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'petty-cash-receipts'
    and (
      public.has_app_permission('petty-cash')
      or public.has_app_permission('petty-cash.input')
    )
  );

create policy petty_cash_receipts_update
  on storage.objects for update to authenticated
  using (bucket_id = 'petty-cash-receipts' and public.has_app_permission('petty-cash'))
  with check (bucket_id = 'petty-cash-receipts' and public.has_app_permission('petty-cash'));

create policy petty_cash_receipts_delete
  on storage.objects for delete to authenticated
  using (bucket_id = 'petty-cash-receipts' and public.has_app_permission('petty-cash'));

notify pgrst, 'reload schema';
