-- Pembalik 20261224070614_tms_epod_return_stops.
-- Kembalikan kontrak aplikasi mobile lama: LOADING / DELIVERY saja.
-- Baris stop, submission, evidence, dan event tetap utuh.

-- Pulihkan definisi tms_epod_submit sebelumnya dengan hanya menghapus
-- guard RETURN yang ditambahkan migrasi tersebut. Ini menjaga perubahan
-- fungsi lain, termasuk validasi dan hak akses yang sudah ada.
do $$
declare
  v_function regprocedure :=
    'public.tms_epod_submit(uuid,text,text,text,double precision,double precision,double precision,timestamptz,text,jsonb,uuid,text,text,text,jsonb)'::regprocedure;
  v_definition text;
  v_guard text := E'  if v_stop.stop_type = ''RETURN'' then\n    raise exception ''Titik kembali ke lokasi awal tidak memerlukan bukti e-POD.'';\n  end if;\n\n';
begin
  select pg_get_functiondef(v_function::oid) into v_definition;
  if position(v_guard in v_definition) = 0 then
    raise exception 'Guard RETURN pada tms_epod_submit tidak ditemukan; rollback dihentikan.';
  end if;

  execute replace(v_definition, v_guard, '');
end;
$$;

-- Urutan penting: ganti tipe stop dulu, hitung ulang progres/status per
-- assignment (termasuk completed_at), kemudian kunci tipe kembali ke
-- LOADING / DELIVERY. Tidak ada DELETE pada submission atau evidence.
do $$
declare
  v_assignment_id uuid;
begin
  for v_assignment_id in
    select distinct assignment_id
    from public.tms_epod_stops
    where stop_type = 'RETURN'
  loop
    update public.tms_epod_stops
    set stop_type = 'DELIVERY'
    where assignment_id = v_assignment_id
      and stop_type = 'RETURN';

    perform public.tms_epod_recompute_status(v_assignment_id);
  end loop;

  if exists (select 1 from public.tms_epod_stops where stop_type = 'RETURN') then
    raise exception 'Masih ada titik RETURN; rollback dihentikan.';
  end if;
end;
$$;

alter table public.tms_epod_stops
  drop constraint tms_epod_stops_type_check;

alter table public.tms_epod_stops
  add constraint tms_epod_stops_type_check
  check (stop_type in ('LOADING', 'DELIVERY'));
