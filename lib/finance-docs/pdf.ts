import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";

import type { FinancialDocument } from "@/lib/finance-docs/issue";

const INK = rgb(0.11, 0.07, 0.23);
const MUTED = rgb(0.42, 0.4, 0.5);
const BRAND = rgb(0.13, 0.12, 0.31);
const RULE = rgb(0.86, 0.85, 0.9);
const TINT = rgb(0.96, 0.95, 0.98);

const PAGE_WIDTH = 595.28; // A4
const PAGE_HEIGHT = 841.89;
const MARGIN = 50;

function money(pence: number) {
  const sign = pence < 0 ? "-" : "";
  return `${sign}£${(Math.abs(pence) / 100).toFixed(2)}`;
}

/** Keep text to what the standard PDF fonts can draw (WinAnsi). */
function safe(text: string) {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E£·é]/g, "");
}

function wrap(text: string, font: PDFFont, size: number, width: number) {
  const words = safe(text).split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * A4 PDF of an issued financial document, drawn only from what was frozen
 * at issue, plus optional live lines (a settlement's payout reference).
 */
export async function renderFinancialDocumentPdf(
  doc: FinancialDocument,
  options: { liveDetails?: Array<[string, string]>; watermark?: string } = {},
) {
  const snap = doc.snapshot;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${snap.title} ${doc.number}`);
  pdf.setAuthor("Mundoria");
  pdf.setCreationDate(new Date(doc.issued_at));
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const right = PAGE_WIDTH - MARGIN;

  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  type Opts = { color?: ReturnType<typeof rgb>; font?: PDFFont; size?: number };
  const text = (target: PDFPage, value: string, x: number, y: number, o: Opts = {}) =>
    target.drawText(safe(value), { color: o.color ?? INK, font: o.font ?? regular, size: o.size ?? 10, x, y });
  const textRight = (value: string, y: number, o: Opts = {}) => {
    const font = o.font ?? regular;
    const size = o.size ?? 10;
    text(page, value, right - font.widthOfTextAtSize(safe(value), size), y, o);
  };
  const rule = (y: number) =>
    page.drawLine({ color: RULE, end: { x: right, y }, start: { x: MARGIN, y }, thickness: 1 });
  const ensure = (y: number, need: number) => {
    if (y - need > MARGIN + 60) return y;
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    text(page, `${snap.title} ${doc.number} (continued)`, MARGIN, PAGE_HEIGHT - MARGIN, { color: MUTED, size: 9 });
    return PAGE_HEIGHT - MARGIN - 30;
  };

  // Header band
  page.drawRectangle({ color: BRAND, height: 110, width: PAGE_WIDTH, x: 0, y: PAGE_HEIGHT - 110 });
  text(page, "MUNDORIA", MARGIN, PAGE_HEIGHT - 60, { color: rgb(1, 1, 1), font: bold, size: 22 });
  text(page, snap.subtitle ?? "Home and office cleaning", MARGIN, PAGE_HEIGHT - 80, { color: rgb(0.85, 0.84, 0.92), size: 10 });
  textRight(snap.title.toUpperCase(), PAGE_HEIGHT - 60, { color: rgb(1, 1, 1), font: bold, size: 20 });
  textRight(doc.number, PAGE_HEIGHT - 80, { color: rgb(0.85, 0.84, 0.92), size: 11 });

  // Parties
  let y = PAGE_HEIGHT - 150;
  const columns = [MARGIN, 330];
  let lowest = y;
  snap.parties.slice(0, 2).forEach((party, index) => {
    const x = columns[index];
    let py = y;
    text(page, party.heading.toUpperCase(), x, py, { color: MUTED, font: bold, size: 8 });
    py -= 16;
    party.lines.forEach((line, lineIndex) => {
      for (const part of wrap(line, lineIndex === 0 ? bold : regular, 10, 215)) {
        text(page, part, x, py, { font: lineIndex === 0 ? bold : regular });
        py -= 14;
      }
    });
    lowest = Math.min(lowest, py);
  });

  // Details
  y = lowest - 14;
  rule(y + 6);
  y -= 14;
  const details = [...snap.details, ...(options.liveDetails ?? [])];
  for (const [label, value] of details) {
    text(page, label, MARGIN, y, { color: MUTED });
    textRight(value, y, { font: bold });
    y -= 15;
  }

  // Lines
  y -= 14;
  page.drawRectangle({ color: TINT, height: 24, width: right - MARGIN, x: MARGIN, y: y - 7 });
  text(page, "Description", MARGIN + 10, y, { color: MUTED, font: bold, size: 9 });
  textRight("Amount", y, { color: MUTED, font: bold, size: 9 });
  y -= 28;
  for (const line of snap.lines) {
    const parts = wrap(line.label, regular, 10, 360);
    y = ensure(y, 13 * parts.length + 20);
    parts.forEach((part, index) => text(page, part, MARGIN + 10, y - index * 13));
    textRight(money(line.amountPence), y);
    y -= 13 * parts.length + 9;
    rule(y + 5);
    y -= 6;
  }

  // Totals
  y -= 8;
  for (const total of snap.totals) {
    y = ensure(y, 24);
    text(page, total.label, 300, y, { color: total.strong ? INK : MUTED, font: total.strong ? bold : regular, size: total.strong ? 12 : 10 });
    textRight(money(total.amountPence), y, { font: total.strong ? bold : regular, size: total.strong ? 14 : 10 });
    y -= total.strong ? 22 : 16;
  }

  // Notes
  y -= 16;
  for (const note of snap.notes) {
    const parts = wrap(note, regular, 9, right - MARGIN);
    y = ensure(y, 12 * parts.length + 6);
    for (const part of parts) {
      text(page, part, MARGIN, y, { color: MUTED, size: 9 });
      y -= 12;
    }
    y -= 4;
  }

  if (options.watermark) {
    text(pdf.getPage(0), options.watermark, MARGIN, MARGIN, { color: MUTED, size: 8 });
  }
  return pdf.save();
}
