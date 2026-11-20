-- Integration checks against existing active employee/admin fixtures. Always roll back.
BEGIN;
DO $$
DECLARE
  actor uuid;
  employee varchar;
  other_employee varchar;
  request_id integer := -2147483000;
  test_date date := current_date;
  expected_rate integer;
  actual record;
  blocked boolean;
BEGIN
  SELECT up.id INTO actor FROM public.user_profiles up JOIN public.roles r ON r.id = up.role_id
    WHERE up.status = 'Aktif' AND r.status = 'Aktif' AND r.permissions ? 'all' LIMIT 1;
  SELECT p.id INTO employee FROM public.pegawai p JOIN public.jabatan j ON j.id = p.jabatan_id
    WHERE p.status = 'Aktif' AND lower(btrim(j.nama)) IN ('maintenance', 'koordinator maintenance', 'maintenance sipil')
      AND (p.tanggal_bergabung IS NULL OR p.tanggal_bergabung <= test_date)
      AND (p.tanggal_keluar IS NULL OR p.tanggal_keluar > test_date)
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p.non_active_periods, '[]'::jsonb)) x WHERE test_date BETWEEN (x->>'from')::date AND (x->>'to')::date)
      AND NOT EXISTS (SELECT 1 FROM public.backup_libur_requests b WHERE b.employee_id = p.id AND b.tanggal = test_date)
    LIMIT 1;
  SELECT p.id INTO other_employee FROM public.pegawai p JOIN public.jabatan j ON j.id = p.jabatan_id
    WHERE p.status = 'Aktif' AND lower(btrim(j.nama)) = 'driver' LIMIT 1;
  IF actor IS NULL OR employee IS NULL OR other_employee IS NULL THEN RAISE EXCEPTION 'Missing integration fixtures'; END IF;
  PERFORM set_config('request.jwt.claim.sub', actor::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT maintenance_amount INTO expected_rate FROM public.backup_libur_settings WHERE id = 1;
  IF expected_rate IS NULL THEN RAISE EXCEPTION 'Settings unreadable'; END IF;

  INSERT INTO public.backup_libur_requests (id, employee_id, tanggal, nominal) VALUES (request_id, employee, test_date, 999999);
  SELECT * INTO actual FROM public.backup_libur_requests WHERE id = request_id;
  IF actual.nominal <> 0 OR actual.status <> 'Menunggu' THEN RAISE EXCEPTION 'Insert snapshot bypass'; END IF;

  blocked := false;
  BEGIN
    INSERT INTO public.backup_libur_requests (id, employee_id, tanggal) VALUES (request_id + 1, employee, test_date);
  EXCEPTION WHEN unique_violation THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Duplicate accepted'; END IF;

  blocked := false;
  BEGIN
    INSERT INTO public.backup_libur_requests (id, employee_id, tanggal) VALUES (request_id + 1, other_employee, test_date);
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%kelompok Maintenance%' THEN RAISE; END IF;
    blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Driver accepted'; END IF;

  blocked := false;
  BEGIN
    UPDATE public.backup_libur_requests SET status = 'Ditolak' WHERE id = request_id;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%Alasan penolakan%' THEN RAISE; END IF;
    blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Missing rejection reason accepted'; END IF;

  UPDATE public.backup_libur_requests SET status = 'Disetujui', nominal = 999999 WHERE id = request_id;
  SELECT * INTO actual FROM public.backup_libur_requests WHERE id = request_id;
  IF actual.nominal <> expected_rate OR actual.approved_by_user_id <> actor OR actual.approved_at IS NULL THEN
    RAISE EXCEPTION 'Approval snapshot invalid';
  END IF;
  UPDATE public.backup_libur_settings SET maintenance_amount = expected_rate + 1000 WHERE id = 1;
  IF (SELECT nominal FROM public.backup_libur_requests WHERE id = request_id) <> expected_rate THEN RAISE EXCEPTION 'Snapshot changed'; END IF;
  UPDATE public.backup_libur_requests SET alasan = 'Should not change' WHERE id = request_id;
  IF FOUND THEN RAISE EXCEPTION 'Approved row editable'; END IF;
  DELETE FROM public.backup_libur_requests WHERE id = request_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Admin delete failed'; END IF;

  -- An authenticated principal without application permissions cannot read settings/requests or insert.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000000', true);
  IF EXISTS (SELECT 1 FROM public.backup_libur_settings) OR EXISTS (SELECT 1 FROM public.backup_libur_requests) THEN
    RAISE EXCEPTION 'Unauthorized read allowed';
  END IF;
  blocked := false;
  BEGIN
    INSERT INTO public.backup_libur_requests (id, employee_id, tanggal) VALUES (request_id, employee, test_date);
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Unauthorized insert allowed'; END IF;
END;
$$;
ROLLBACK;
