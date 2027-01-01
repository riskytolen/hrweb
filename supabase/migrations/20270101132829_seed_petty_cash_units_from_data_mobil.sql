-- Salin satu kali daftar UNIT dari Data Mobil (ga_vehicles) ke master
-- Petty Cash (petty_cash_units). Bukan sinkronisasi otomatis: setelah ini
-- kedua daftar dikelola terpisah.

do $$
begin
  if exists (select 1 from public.petty_cash_units) then
    raise exception 'Master UNIT Petty Cash sudah berisi data; salinan awal tidak dijalankan ulang.';
  end if;

  insert into public.petty_cash_units (nama, urutan, status)
  values
    ('B 1141 ZKV', 1, 'Aktif'),
    ('B 1260 PRL', 2, 'Aktif'),
    ('B 4159 EAH', 3, 'Tidak Aktif'),
    ('B 9031 ECD', 4, 'Aktif'),
    ('B 9044 ECD', 5, 'Aktif'),
    ('B 9046 ECD', 6, 'Aktif'),
    ('B 9048 ECD', 7, 'Aktif'),
    ('B 9073 TXW', 8, 'Aktif'),
    ('B 9078 TXW', 9, 'Aktif'),
    ('B 9152 TYK', 10, 'Aktif'),
    ('B 9153 UCT', 11, 'Aktif'),
    ('B 9206 BXT', 12, 'Aktif'),
    ('B 9213 BXT', 13, 'Aktif'),
    ('B 9221 FXX', 14, 'Aktif'),
    ('B 9246 SCA', 15, 'Aktif'),
    ('B 9264 BCN (THERMO)', 16, 'Aktif'),
    ('B 9275 SXW', 17, 'Aktif'),
    ('B 9279 BXA', 18, 'Aktif'),
    ('B 9402 BCU', 19, 'Aktif'),
    ('B 9442 FXS', 20, 'Tidak Aktif'),
    ('B 9448 BRO', 21, 'Tidak Aktif'),
    ('B 9448 PCU', 22, 'Aktif'),
    ('B 9472 UCR', 23, 'Aktif'),
    ('B 9525 BCN', 24, 'Aktif'),
    ('B 9577 FCK', 25, 'Aktif'),
    ('B 9624 ZCA (WB)', 26, 'Aktif'),
    ('B 9659 ECC', 27, 'Aktif'),
    ('B 9671 ZCA (WA)', 28, 'Tidak Aktif'),
    ('B 9688 SCE', 29, 'Tidak Aktif'),
    ('B 9691 TCG', 30, 'Aktif'),
    ('B 9700 ECC', 31, 'Aktif'),
    ('B 9717 NCE', 32, 'Tidak Aktif'),
    ('B 9717 ZCA', 33, 'Aktif'),
    ('B 9761 BCX (WC)', 34, 'Aktif'),
    ('B 9808 FXR', 35, 'Aktif'),
    ('B 9864 TCO (WD)', 36, 'Aktif'),
    ('B 9913 UXR', 37, 'Aktif'),
    ('B 9972 UCO', 38, 'Aktif'),
    ('F 8977 AY', 39, 'Tidak Aktif');
end
$$;
