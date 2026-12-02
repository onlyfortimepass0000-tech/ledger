// Invoice PDF, built in the browser: an 80 mm receipt that also prints on a POS printer.
// Doing this on the user's own device means any number of invoices put zero load on the
// server, and nothing is stored: the PDF is rebuilt from the bill whenever it is wanted.
// The PDF library and fonts are only downloaded the first time an invoice is made.
import type { PDFFont } from "pdf-lib";
import type { Bill } from "../../shared/types";
import { CAFE_HEADER_LINES, CAFE_NAME, CAFE_TIMEZONE, formatTable } from "../../shared/cafe";

const PAGE_WIDTH = 226.77; // 80 mm in PDF points (1 pt = 1/72 inch)
const MARGIN = 12;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;

type FontBytes = { regular: ArrayBuffer; bold: ArrayBuffer };
let fontsPromise: Promise<FontBytes> | null = null;

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Could not load the invoice font. Please try again.");
  return res.arrayBuffer();
}

/** Fonts are fetched once and reused for every invoice. */
function loadFonts(): Promise<FontBytes> {
  fontsPromise ??= Promise.all([
    fetchBytes("/fonts/DejaVuSans-subset.ttf"),
    fetchBytes("/fonts/DejaVuSans-Bold-subset.ttf"),
  ])
    .then(([regular, bold]) => ({ regular, bold }))
    .catch((err) => {
      fontsPromise = null; // allow a retry
      throw err;
    });
  return fontsPromise;
}

// The embedded fonts cover Latin letters, digits, common punctuation and the rupee sign.
// Anything else (e.g. Devanagari item names) is shown as "?" instead of breaking the PDF.
const UNSUPPORTED = /[^ -~ -ÿ–—‘’“”•…₹]/g;
const clean = (s: string) => s.replace(/[  ]/g, " ").replace(UNSUPPORTED, "?");

const money = (n: number) =>
  "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function formatDateTime(iso: string): string {
  return clean(
    new Date(iso).toLocaleString("en-IN", {
      timeZone: CAFE_TIMEZONE,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }),
  );
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = "";
  const push = (word: string) => {
    // a single very long word: break it by characters
    let chunk = "";
    for (const ch of word) {
      if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth && chunk) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    current = chunk;
  };
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const trial = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(trial, size) <= maxWidth) {
      current = trial;
    } else if (!current) {
      push(word);
    } else {
      lines.push(current);
      current = "";
      if (font.widthOfTextAtSize(word, size) <= maxWidth) current = word;
      else push(word);
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

type Op =
  | { kind: "text"; text: string; y: number; size: number; bold: boolean; align: "left" | "center" | "right" }
  | { kind: "line"; y: number; dashed: boolean };

export function invoiceFileName(bill: Bill): string {
  const where = bill.tableNumber ? `-T${bill.tableNumber}` : "";
  return `Invoice-${bill.invoiceNo}${where}.pdf`;
}

/** Builds the invoice for a bill and returns the PDF file's bytes. */
export async function buildInvoicePdf(bill: Bill): Promise<Uint8Array> {
  const [{ PDFDocument, rgb }, fontkitModule, fontBytes] = await Promise.all([
    import("pdf-lib"),
    import("@pdf-lib/fontkit"),
    loadFonts(),
  ]);

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkitModule.default);
  const regular = await doc.embedFont(fontBytes.regular, { subset: true });
  const bold = await doc.embedFont(fontBytes.bold, { subset: true });
  const fontFor = (isBold: boolean) => (isBold ? bold : regular);

  // ---- lay everything out top to bottom first, so the page can be exactly as tall as needed ----
  const ops: Op[] = [];
  let y = MARGIN + 4;

  const line = (dashed = true) => {
    ops.push({ kind: "line", y, dashed });
    y += 8;
  };
  const text = (
    t: string,
    size: number,
    opts: { bold?: boolean; align?: "left" | "center" | "right"; gap?: number } = {},
  ) => {
    y += size;
    ops.push({ kind: "text", text: clean(t), y, size, bold: !!opts.bold, align: opts.align ?? "left" });
    y += opts.gap ?? 3;
  };
  /** label on the left, value on the right, on the same baseline */
  const pair = (label: string, value: string, size = 8.5, boldValue = true) => {
    y += size;
    ops.push({ kind: "text", text: clean(label), y, size, bold: false, align: "left" });
    ops.push({ kind: "text", text: clean(value), y, size, bold: boldValue, align: "right" });
    y += 4;
  };

  text(CAFE_NAME.toUpperCase(), 18, { bold: true, align: "center", gap: 2 });
  for (const h of CAFE_HEADER_LINES) text(h, 8, { align: "center", gap: 1 });
  y += 4;
  text(bill.status === "paid" ? "INVOICE" : "BILL (NOT PAID YET)", 9, { bold: true, align: "center", gap: 6 });
  line();

  pair("Invoice no.", bill.invoiceNo);
  pair("Date", formatDateTime(bill.createdAt));
  pair("Table", formatTable(bill.tableNumber));
  y += 2;
  line();

  y += 8;
  ops.push({ kind: "text", text: "ITEM", y, size: 7.5, bold: true, align: "left" });
  ops.push({ kind: "text", text: "AMOUNT", y, size: 7.5, bold: true, align: "right" });
  y += 5;

  for (const l of bill.lines) {
    for (const part of wrap(clean(l.name), bold, 9, CONTENT_WIDTH)) {
      y += 9;
      ops.push({ kind: "text", text: part, y, size: 9, bold: true, align: "left" });
      y += 2;
    }
    y += 8.5;
    ops.push({ kind: "text", text: `${l.quantity} × ${money(l.unitPrice)}`, y, size: 8.5, bold: false, align: "left" });
    ops.push({ kind: "text", text: money(l.lineTotal), y, size: 9, bold: true, align: "right" });
    y += 6;
  }
  y += 2;
  line();

  pair("Items", String(bill.itemCount), 8.5, false);
  y += 4;
  y += 14;
  ops.push({ kind: "text", text: "TOTAL", y, size: 12, bold: true, align: "left" });
  ops.push({ kind: "text", text: money(bill.total), y, size: 15, bold: true, align: "right" });
  y += 8;
  line();

  if (bill.status === "paid" && bill.paidAt) {
    text(`PAID  ${formatDateTime(bill.paidAt)}`, 8.5, { bold: true, align: "center", gap: 6 });
  } else {
    text("Payment pending", 8.5, { align: "center", gap: 6 });
  }
  text("Thank you! Visit again.", 9, { align: "center", gap: 3 });
  text(`${CAFE_NAME} Counter Ledger`, 6.5, { align: "center", gap: 0 });

  const pageHeight = y + MARGIN;

  // ---- draw ----
  const page = doc.addPage([PAGE_WIDTH, pageHeight]);
  const ink = rgb(0.1, 0.07, 0.05);
  for (const op of ops) {
    const pdfY = pageHeight - op.y;
    if (op.kind === "line") {
      page.drawLine({
        start: { x: MARGIN, y: pdfY },
        end: { x: PAGE_WIDTH - MARGIN, y: pdfY },
        thickness: 0.6,
        color: ink,
        dashArray: op.dashed ? [2, 2] : undefined,
      });
      continue;
    }
    const font = fontFor(op.bold);
    const width = font.widthOfTextAtSize(op.text, op.size);
    const x =
      op.align === "center"
        ? (PAGE_WIDTH - width) / 2
        : op.align === "right"
          ? PAGE_WIDTH - MARGIN - width
          : MARGIN;
    page.drawText(op.text, { x, y: pdfY, size: op.size, font, color: ink });
  }

  doc.setTitle(`Invoice ${bill.invoiceNo}`);
  doc.setProducer(`${CAFE_NAME} Counter Ledger`);
  return doc.save();
}

/** Builds the invoice and hands it to the browser as a file download. */
export async function downloadInvoice(bill: Bill): Promise<void> {
  const bytes = await buildInvoicePdf(bill);
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = invoiceFileName(bill);
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Free the file from memory shortly after the download has started.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
