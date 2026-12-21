-- ═══════════════════════════════════════════════════════════════
-- MIGRATION: e-POD backup arsip lokal (ZIP mingguan)
-- ───────────────────────────────────────────────────────────────
-- - Mencatat pekerjaan backup per pekan operasional, bagian ZIP, dan
--   daftar file bukti yang harus masuk tiap bagian.
-- - Menandai evidence yang filenya sudah dihapus dari Storage setelah
--   backup terverifikasi; metadata pengiriman tetap utuh.
-- - Semua tabel baru hanya untuk service_role (diakses lewat API server).
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.tms_epod_backup_jobs (
  id uuid primary key default gen_random_uuid(),
  month_start date not null,
  week_start date not null,
  period_start date not null,
  period_end date not null,
  status text not null default 'ready'
    check (status in ('ready', 'verified', 'partially_deleted', 'deleted')),
  snapshot jsonb not null default '{}'::jsonb,
  created_by uuid not null,
  created_by_email text,
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  deleted_at timestamptz,
  constraint tms_epod_backup_jobs_period_check
    check (period_start <= period_end),
  constraint tms_epod_backup_jobs_week_check
    check (week_start <= period_start)
);

create index if not exists tms_epod_backup_jobs_period_idx
  on public.tms_epod_backup_jobs (period_start, period_end, created_at desc);

create table if not exists public.tms_epod_backup_parts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.tms_epod_backup_jobs(id) on delete cascade,
  part_no integer not null,
  filename text not null,
  item_count integer not null default 0,
  total_bytes bigint not null default 0,
  status text not null default 'pending'
    check (status in ('pending', 'verified')),
  verified_at timestamptz,
  verified_by uuid,
  local_filename text,
  zip_sha256 text,
  created_at timestamptz not null default now(),
  constraint tms_epod_backup_parts_job_no_key unique (job_id, part_no),
  constraint tms_epod_backup_parts_part_no_check check (part_no >= 1)
);

create index if not exists tms_epod_backup_parts_job_idx
  on public.tms_epod_backup_parts (job_id, part_no);

create table if not exists public.tms_epod_backup_items (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.tms_epod_backup_jobs(id) on delete cascade,
  part_id uuid not null references public.tms_epod_backup_parts(id) on delete cascade,
  evidence_id uuid references public.tms_epod_evidence(id) on delete set null,
  assignment_id uuid,
  submission_id uuid,
  bucket_id text not null default 'tms-epod-evidence',
  object_path text not null,
  entry_path text not null,
  size_bytes bigint not null default 0,
  mime_type text,
  original_filename text,
  crc32 text,
  status text not null default 'pending'
    check (status in ('pending', 'verified', 'deleting', 'deleted', 'skipped', 'failed')),
  deleted_at timestamptz,
  deleted_by uuid,
  last_error text,
  created_at timestamptz not null default now()
);

create index if not exists tms_epod_backup_items_job_status_idx
  on public.tms_epod_backup_items (job_id, status);

create index if not exists tms_epod_backup_items_part_idx
  on public.tms_epod_backup_items (part_id, status);

create index if not exists tms_epod_backup_items_evidence_idx
  on public.tms_epod_backup_items (evidence_id);

create unique index if not exists tms_epod_backup_items_job_evidence_key
  on public.tms_epod_backup_items (job_id, evidence_id)
  where evidence_id is not null;

-- Jejak arsip pada metadata evidence. File Storage boleh dihapus, baris tetap ada.
alter table public.tms_epod_evidence
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid,
  add column if not exists archive_part_id uuid,
  add column if not exists archive_entry_path text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'tms_epod_evidence_archive_part_id_fkey'
  ) then
    alter table public.tms_epod_evidence
      add constraint tms_epod_evidence_archive_part_id_fkey
      foreign key (archive_part_id)
      references public.tms_epod_backup_parts(id)
      on delete set null;
  end if;
end $$;

create index if not exists tms_epod_evidence_archived_idx
  on public.tms_epod_evidence (archived_at)
  where archived_at is not null;

-- Kunci akses langsung: hanya service_role.
alter table public.tms_epod_backup_jobs enable row level security;
alter table public.tms_epod_backup_parts enable row level security;
alter table public.tms_epod_backup_items enable row level security;

revoke all on table public.tms_epod_backup_jobs from public, anon, authenticated;
revoke all on table public.tms_epod_backup_parts from public, anon, authenticated;
revoke all on table public.tms_epod_backup_items from public, anon, authenticated;

grant all on table public.tms_epod_backup_jobs to service_role;
grant all on table public.tms_epod_backup_parts to service_role;
grant all on table public.tms_epod_backup_items to service_role;

notify pgrst, 'reload schema';
