/**
 * Helper tata letak teks PDF murni (tanpa dependensi jsPDF).
 *
 * `measure` wajib memakai font dan ukuran huruf yang sama dengan yang
 * dipakai saat menggambar, sehingga lebar baris yang dihitung benar-benar
 * sesuai hasil render.
 */
export function wrapTextToWidth(
  text: string,
  maxWidth: number,
  measure: (value: string) => number,
): string[] {
  const width = Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : 1;
  const source = (text ?? "").replace(/\r\n?/g, "\n");
  const lines: string[] = [];

  for (const paragraph of source.split("\n")) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }

    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measure(candidate) <= width) {
        current = candidate;
        continue;
      }

      if (current) {
        lines.push(current);
        current = "";
      }

      if (measure(word) <= width) {
        current = word;
        continue;
      }

      // Kata tunggal yang lebih lebar dari kolom (mis. token panjang tanpa
      // spasi) tetap dipecah per karakter agar tidak keluar batas kanan.
      let segment = "";
      for (const char of Array.from(word)) {
        const next = segment + char;
        if (segment && measure(next) > width) {
          lines.push(segment);
          segment = char;
        } else {
          segment = next;
        }
      }
      current = segment;
    }

    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [""];
}
