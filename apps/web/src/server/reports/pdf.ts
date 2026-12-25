import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/** Generador de informes PDF sin dependencias nativas (pdf-lib, MIT). */

export type PdfSection = { title: string; columns?: string[]; widths?: number[]; rows?: string[][]; lines?: string[]; empty?: string };
export type PdfReport = { clinic: string; title: string; subtitle: string; kpis: { label: string; value: string }[]; sections: PdfSection[]; footer: string };

const A4: [number, number] = [595.28, 841.89];
const M = 48;
const INK = rgb(0.11, 0.12, 0.17);
const MUTED = rgb(0.42, 0.45, 0.52);
const ACCENT = rgb(0.29, 0.33, 0.85);
const LINE = rgb(0.88, 0.89, 0.92);

// Helvetica estándar usa WinAnsi: se reemplazan caracteres fuera de ese juego.
const safe = (s: string) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[—–]/g, "-").replace(/[•·]/g, "-").replace(/→/g, "->").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");

export async function renderReport(r: PdfReport): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(r.title); doc.setAuthor("VIZIUM Assistant"); doc.setProducer("VIZIUM Software"); doc.setCreator("VIZIUM Assistant — Dental Edition");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage(A4);
  let y = A4[1] - M;

  const text = (p: PDFPage, s: string, x: number, yy: number, size = 10, f: PDFFont = font, color = INK) =>
    p.drawText(safe(s), { x, y: yy, size, font: f, color });
  const fit = (s: string, width: number, size: number, f: PDFFont) => {
    const full = safe(s);
    if (f.widthOfTextAtSize(full, size) <= width) return full;
    let out = full;
    while (out.length > 1 && f.widthOfTextAtSize(out + "...", size) > width) out = out.slice(0, -1);
    return out + "...";
  };
  const ensure = (h: number) => {
    if (y - h < M + 30) { page = doc.addPage(A4); y = A4[1] - M; }
  };

  // Cabecera
  page.drawRectangle({ x: 0, y: A4[1] - 6, width: A4[0], height: 6, color: ACCENT });
  text(page, "VIZIUM ASSISTANT", M, y, 9, bold, ACCENT);
  text(page, r.clinic, A4[0] - M - font.widthOfTextAtSize(safe(r.clinic), 9), y, 9, font, MUTED);
  y -= 30;
  text(page, r.title, M, y, 20, bold); y -= 18;
  text(page, r.subtitle, M, y, 10, font, MUTED); y -= 28;

  // KPIs
  const kw = (A4[0] - 2 * M - (r.kpis.length - 1) * 10) / r.kpis.length;
  r.kpis.forEach((k, i) => {
    const x = M + i * (kw + 10);
    page.drawRectangle({ x, y: y - 46, width: kw, height: 52, borderColor: LINE, borderWidth: 1, color: rgb(0.97, 0.97, 0.99) });
    text(page, fit(k.value, kw - 16, 16, bold), x + 8, y - 20, 16, bold);
    text(page, fit(k.label, kw - 16, 8, font), x + 8, y - 36, 8, font, MUTED);
  });
  y -= 74;

  for (const s of r.sections) {
    ensure(60);
    text(page, s.title, M, y, 12, bold); y -= 8;
    page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 1, color: LINE }); y -= 16;
    if (s.lines) for (const l of s.lines) { ensure(16); text(page, fit(l, A4[0] - 2 * M, 9.5, font), M, y, 9.5); y -= 14; }
    if (s.columns && s.rows) {
      const total = A4[0] - 2 * M;
      const widths = (s.widths ?? s.columns.map(() => 1 / s.columns!.length)).map((w) => w * total);
      const drawRow = (cells: string[], f: PDFFont, color = INK) => {
        let x = M;
        cells.forEach((c, i) => { text(page, fit(c, widths[i] - 6, 9, f), x, y, 9, f, color); x += widths[i]; });
        y -= 14;
      };
      if (s.rows.length === 0) { text(page, s.empty ?? "Sin registros.", M, y, 9.5, font, MUTED); y -= 14; }
      else {
        drawRow(s.columns, bold, MUTED);
        for (const row of s.rows) { ensure(16); drawRow(row, font); }
      }
    }
    y -= 14;
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawText(safe(r.footer), { x: M, y: 26, size: 7.5, font, color: MUTED });
    const n = `Página ${i + 1} de ${pages.length}`;
    p.drawText(safe(n), { x: A4[0] - M - font.widthOfTextAtSize(safe(n), 7.5), y: 26, size: 7.5, font, color: MUTED });
  });
  return doc.save();
}
