-- ═══════════════════════════════════════════════════════════════
-- MIGRATION: Finance closing sequence order
-- ───────────────────────────────────────────────────────────────
-- - Urutan closing mengikuti bulan paling awal sejak books_start_month
--   yang belum berstatus close, bukan bulan terakhir di tabel status.
-- - Memperbaiki deadlock saat beberapa bulan berurutan sama-sama reopen:
--   bulan tertua ditutup ulang lebih dulu, lalu bulan berikutnya.
-- - Aturan lain (otorisasi, lock, periode harus berakhir, idempotensi,
--   saldo pembuka berantai, snapshot immutable) tidak berubah.
-- ═══════════════════════════════════════════════════════════════

-- ─── 10. RPC close_finance_month ───
CREATE OR REPLACE FUNCTION public.close_finance_month(p_period_start date)
RETURNS public.finance_month_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_start date;
  v_end date;
  v_books date;
  v_tz text;
  v_today date;
  v_settings public.finance_company_settings%ROWTYPE;
  v_expected date;
  v_seq integer;
  v_opening_prev BIGINT;
  v_deficit BIGINT;
  v_opening BIGINT;
  v_revenue BIGINT; v_subtotal BIGINT; v_ppn BIGINT; v_pph BIGINT;
  v_expenses BIGINT; v_cash_in BIGINT; v_adj_in BIGINT; v_adj_out BIGINT;
  v_ending BIGINT; v_net BIGINT; v_onhand BIGINT;
  v_open_ar BIGINT; v_new_inv BIGINT; v_period_pay BIGINT; v_close_ar BIGINT;
  v_inv_count integer; v_pay_count integer; v_exp_count integer; v_adj_count integer;
  v_snapshot jsonb;
  v_hash text;
  v_actor uuid;
  v_email text; v_nama text;
  v_existing public.finance_month_events%ROWTYPE;
BEGIN
  IF NOT public.finance_can_close() THEN
    RAISE EXCEPTION 'FINANCE_FORBIDDEN: butuh hak Finance penuh untuk tutup buku'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('finance_month_close'));

  IF p_period_start IS NULL OR p_period_start <> date_trunc('month', p_period_start)::date THEN
    RAISE EXCEPTION 'FINANCE_PERIOD_INVALID: period_start harus tanggal 1 awal bulan'
      USING ERRCODE = 'P0001';
  END IF;
  v_start := p_period_start;
  v_end := (v_start + INTERVAL '1 month - 1 day')::date;

  SELECT * INTO v_settings FROM public.finance_company_settings WHERE id = 1 FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FINANCE_SETTINGS_MISSING: pengaturan finance belum ada'
      USING ERRCODE = 'P0001';
  END IF;
  v_books := COALESCE(v_settings.books_start_month, DATE '2026-09-01');
  v_tz := COALESCE(NULLIF(v_settings.finance_timezone, ''), 'Asia/Jakarta');
  BEGIN
    v_today := (now() AT TIME ZONE v_tz)::date;
  EXCEPTION WHEN OTHERS THEN
    v_today := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  END;

  IF v_today <= v_end THEN
    RAISE EXCEPTION 'FINANCE_PERIOD_NOT_ENDED: periode % belum berakhir', v_start
      USING ERRCODE = 'P0001';
  END IF;

  IF v_start < v_books THEN
    RAISE EXCEPTION 'FINANCE_BEFORE_BOOKS_START:%', v_start
      USING ERRCODE = 'P0001';
  END IF;

  -- Idempotent: bila bulan ini sudah closed, kembalikan snapshot aktif.
  SELECT * INTO v_existing FROM public.finance_month_events
  WHERE period_start = v_start
  ORDER BY event_seq DESC LIMIT 1;
  IF FOUND AND v_existing.event_type = 'close' THEN
    -- Pastikan tidak ada bulan sesudahnya yang sudah closed (konsistensi).
    RETURN v_existing;
  END IF;
  IF FOUND AND v_existing.event_type = 'reopen' THEN
    -- Reclose bulan yang sedang reopened: lanjutkan di bawah dengan seq baru.
    NULL;
  END IF;

  -- Tentukan bulan yang seharusnya ditutup berikutnya.
  -- Urutan closing selalu kronologis: bulan paling awal sejak awal pembukuan
  -- yang belum berstatus close. Reopen berantai (mis. Sep & Okt sama-sama
  -- reopen) ditutup ulang berurutan mulai dari bulan tertua.
  SELECT gs::date INTO v_expected
  FROM generate_series(v_books::timestamp, v_start::timestamp, INTERVAL '1 month') AS gs
  LEFT JOIN public.finance_month_status s ON s.period_start = gs::date
  WHERE COALESCE(s.state, 'open') <> 'close'
  ORDER BY gs
  LIMIT 1;

  IF v_expected IS NULL THEN
    RAISE EXCEPTION 'FINANCE_SEQUENCE: tidak ada bulan terbuka yang perlu ditutup pada atau sebelum %', v_start
      USING ERRCODE = 'P0001';
  END IF;

  IF v_start <> v_expected THEN
    RAISE EXCEPTION 'FINANCE_SEQUENCE: bulan berikutnya yang harus ditutup adalah %, bukan %', v_expected, v_start
      USING ERRCODE = 'P0001';
  END IF;

  -- Saldo pembuka: bulan pertama memakai initial, berikutnya max(0, saldo akhir sebelumnya).
  IF v_start = v_books THEN
    v_opening_prev := NULL;
    v_deficit := 0;
    v_opening := COALESCE(v_settings.initial_cash_balance, 0);
  ELSE
    SELECT ending_cash_balance INTO v_opening_prev
    FROM public.finance_month_status WHERE period_start = (v_start - INTERVAL '1 month')::date;
    IF v_opening_prev IS NULL THEN
      RAISE EXCEPTION 'FINANCE_SEQUENCE: saldo bulan sebelumnya belum tersedia'
        USING ERRCODE = 'P0001';
    END IF;
    v_deficit := CASE WHEN v_opening_prev < 0 THEN -v_opening_prev ELSE 0 END;
    v_opening := CASE WHEN v_opening_prev < 0 THEN 0 ELSE v_opening_prev END;
  END IF;

  -- Agregat Laba Rugi & kas periode (langsung di DB agar lengkap).
  SELECT COALESCE(SUM(total_amount),0), COALESCE(SUM(subtotal),0),
         COALESCE(SUM(ppn_amount),0), COALESCE(SUM(pph_amount),0), COUNT(*)
    INTO v_revenue, v_subtotal, v_ppn, v_pph, v_inv_count
  FROM public.finance_invoices WHERE invoice_date BETWEEN v_start AND v_end;

  SELECT COALESCE(SUM(amount),0), COUNT(*)
    INTO v_expenses, v_exp_count
  FROM public.finance_expenses WHERE expense_date BETWEEN v_start AND v_end;

  SELECT COALESCE(SUM(amount),0), COUNT(*)
    INTO v_cash_in, v_pay_count
  FROM public.finance_invoice_payments WHERE payment_date BETWEEN v_start AND v_end;

  SELECT COALESCE(SUM(CASE WHEN type='Masuk' THEN amount ELSE 0 END),0),
         COALESCE(SUM(CASE WHEN type='Keluar' THEN amount ELSE 0 END),0),
         COUNT(*)
    INTO v_adj_in, v_adj_out, v_adj_count
  FROM public.finance_cash_adjustments WHERE adjustment_date BETWEEN v_start AND v_end;

  v_net := v_revenue - v_expenses;
  v_onhand := v_cash_in - v_expenses;
  v_ending := v_opening + v_cash_in + v_adj_in - v_expenses - v_adj_out;

  -- Piutang per invoice agar tidak negatif per baris.
  WITH inv_through AS (
    SELECT id, total_amount FROM public.finance_invoices WHERE invoice_date <= v_end
  ), paid_open AS (
    SELECT invoice_id, SUM(amount) AS paid FROM public.finance_invoice_payments
    WHERE payment_date < v_start GROUP BY invoice_id
  ), paid_close AS (
    SELECT invoice_id, SUM(amount) AS paid FROM public.finance_invoice_payments
    WHERE payment_date <= v_end GROUP BY invoice_id
  )
  SELECT
    COALESCE(SUM(GREATEST(i.total_amount - COALESCE(o.paid,0), 0)) FILTER (WHERE i.id IN (SELECT id FROM public.finance_invoices WHERE invoice_date < v_start)), 0),
    COALESCE(SUM(GREATEST(i.total_amount - COALESCE(c.paid,0), 0)), 0)
  INTO v_open_ar, v_close_ar
  FROM inv_through i
  LEFT JOIN paid_open o ON o.invoice_id = i.id
  LEFT JOIN paid_close c ON c.invoice_id = i.id;

  v_new_inv := v_revenue;
  v_period_pay := v_cash_in;

  -- Snapshot detail (terurut stabil untuk hash konsisten).
  SELECT jsonb_build_object(
    'period_start', v_start::text,
    'period_end', v_end::text,
    'calculation_version', 'finance-close-v1',
    'company', jsonb_build_object(
      'company_name', v_settings.company_name, 'address', v_settings.address,
      'npwp', v_settings.npwp, 'phone', v_settings.phone, 'email', v_settings.email,
      'logo_url', v_settings.logo_url, 'initial_cash_balance', v_settings.initial_cash_balance,
      'books_start_month', v_books::text, 'timezone', v_tz
    ),
    'totals', jsonb_build_object(
      'opening_prev_balance', v_opening_prev, 'deficit_reset', v_deficit, 'opening_cash_balance', v_opening,
      'cash_in', v_cash_in, 'cash_out_expenses', v_expenses,
      'adjustment_in', v_adj_in, 'adjustment_out', v_adj_out, 'ending_cash_balance', v_ending,
      'revenue_total', v_revenue, 'revenue_subtotal', v_subtotal, 'ppn_amount', v_ppn, 'pph_amount', v_pph,
      'expense_total', v_expenses, 'net_profit', v_net, 'cash_on_hand_profit', v_onhand,
      'opening_receivable', v_open_ar, 'new_invoices_total', v_new_inv,
      'period_payments_total', v_period_pay, 'closing_receivable', v_close_ar
    ),
    'counts', jsonb_build_object(
      'invoices', v_inv_count, 'payments', v_pay_count,
      'expenses', v_exp_count, 'adjustments', v_adj_count
    ),
    'invoices', COALESCE((
      SELECT jsonb_agg(row_to_json(t) ORDER BY t.id) FROM (
        SELECT i.id, i.invoice_no, i.invoice_date, i.due_date, i.client_id,
               c.contact_name AS client_contact, c.company_name AS client_company,
               i.description, i.subtotal, i.trip_amount, i.toll_amount, i.parking_amount,
               i.other_amount, i.tax_scheme, i.tax_base_amount, i.ppn_percent, i.ppn_amount,
               i.pph_percent, i.pph_amount, i.total_amount, i.notes,
               COALESCE((SELECT SUM(p.amount) FROM public.finance_invoice_payments p WHERE p.invoice_id = i.id AND p.payment_date <= v_end), 0) AS paid_through_end,
               GREATEST(i.total_amount - COALESCE((SELECT SUM(p.amount) FROM public.finance_invoice_payments p WHERE p.invoice_id = i.id AND p.payment_date <= v_end), 0), 0) AS remaining_as_of_end
        FROM public.finance_invoices i
        LEFT JOIN public.finance_clients c ON c.id = i.client_id
        WHERE i.invoice_date BETWEEN v_start AND v_end
      ) t
    ), '[]'::jsonb),
    'period_payments', COALESCE((
      SELECT jsonb_agg(row_to_json(t) ORDER BY t.id) FROM (
        SELECT p.id, p.invoice_id, p.payment_date, p.amount, p.method, p.notes,
               i.invoice_no, i.invoice_date
        FROM public.finance_invoice_payments p
        JOIN public.finance_invoices i ON i.id = p.invoice_id
        WHERE p.payment_date BETWEEN v_start AND v_end
      ) t
    ), '[]'::jsonb),
    'expenses', COALESCE((
      SELECT jsonb_agg(row_to_json(t) ORDER BY t.id) FROM (
        SELECT e.id, e.expense_date, e.category_id, cat.name AS category_name, cat.color AS category_color,
               e.description, e.vendor, e.method, e.amount, e.notes
        FROM public.finance_expenses e
        LEFT JOIN public.finance_expense_categories cat ON cat.id = e.category_id
        WHERE e.expense_date BETWEEN v_start AND v_end
      ) t
    ), '[]'::jsonb),
    'adjustments', COALESCE((
      SELECT jsonb_agg(row_to_json(t) ORDER BY t.id) FROM (
        SELECT a.id, a.adjustment_date, a.type, a.amount, a.description, a.notes
        FROM public.finance_cash_adjustments a
        WHERE a.adjustment_date BETWEEN v_start AND v_end
      ) t
    ), '[]'::jsonb),
    'receivables_as_of_end', COALESCE((
      SELECT jsonb_agg(row_to_json(t) ORDER BY t.id) FROM (
        SELECT i.id, i.invoice_no, i.invoice_date, i.due_date,
               c.contact_name AS client_contact, c.company_name AS client_company,
               i.total_amount AS total,
               COALESCE(pp.paid, 0) AS paid,
               GREATEST(i.total_amount - COALESCE(pp.paid, 0), 0) AS remaining,
               CASE
                 WHEN GREATEST(i.total_amount - COALESCE(pp.paid, 0), 0) <= 0 THEN 'Lunas'
                 WHEN COALESCE(pp.paid, 0) > 0 THEN 'Sebagian'
                 ELSE 'Belum Lunas'
               END AS status_as_of_end
        FROM public.finance_invoices i
        LEFT JOIN public.finance_clients c ON c.id = i.client_id
        LEFT JOIN (
          SELECT invoice_id, SUM(amount) AS paid
          FROM public.finance_invoice_payments WHERE payment_date <= v_end GROUP BY invoice_id
        ) pp ON pp.invoice_id = i.id
        WHERE i.invoice_date <= v_end
          AND (i.total_amount - COALESCE(pp.paid, 0)) > 0
      ) t
    ), '[]'::jsonb)
  ) INTO v_snapshot;

  v_hash := md5(v_snapshot::text);

  v_actor := auth.uid();
  SELECT up.email, up.nama INTO v_email, v_nama
  FROM public.user_profiles up WHERE up.id = v_actor;

  SELECT COALESCE(MAX(event_seq), 0) + 1 INTO v_seq
  FROM public.finance_month_events WHERE period_start = v_start;

  INSERT INTO public.finance_month_events (
    period_start, period_end, event_seq, event_type, calculation_version,
    opening_prev_balance, deficit_reset, opening_cash_balance,
    cash_in, cash_out_expenses, adjustment_in, adjustment_out, ending_cash_balance,
    revenue_total, revenue_subtotal, ppn_amount, pph_amount,
    expense_total, net_profit, cash_on_hand_profit,
    opening_receivable, new_invoices_total, period_payments_total, closing_receivable,
    invoice_count, payment_count, expense_count, adjustment_count,
    snapshot_data, source_hash, actor_user_id, actor_email, actor_name, reason
  ) VALUES (
    v_start, v_end, v_seq, 'close', 'finance-close-v1',
    v_opening_prev, v_deficit, v_opening,
    v_cash_in, v_expenses, v_adj_in, v_adj_out, v_ending,
    v_revenue, v_subtotal, v_ppn, v_pph,
    v_expenses, v_net, v_onhand,
    v_open_ar, v_new_inv, v_period_pay, v_close_ar,
    v_inv_count, v_pay_count, v_exp_count, v_adj_count,
    v_snapshot, v_hash, v_actor, v_email, v_nama, NULL
  )
  RETURNING * INTO v_existing;

  RETURN v_existing;
END;
$$;

REVOKE ALL ON FUNCTION public.close_finance_month(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_finance_month(date) TO authenticated;
