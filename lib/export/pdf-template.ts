import path from "node:path";

import PDFDocument from "pdfkit";
import sharp from "sharp";

/** Brand tokens for every exported document (the same purple as the app's `--primary`). */
export const BRAND = {
  name: "Bren Raphael's",
  line: "Ube Jam & Halaya",
  purple: "#5b2a86",
  plum: "#2e1a47",
  ink: "#18181b",
  muted: "#71717a",
  rule: "#e4e4e7",
  faint: "#f0f0f2",
  panel: "#fafafa",
  head: "#f4f4f5",
  tint: "#f4f1f8",
  up: "#16a34a",
  down: "#dc2626",
  warn: "#ea580c",
} as const;

/** How a figure reads: green for better, red for worse, orange for a loss to watch. */
export type Tone = "up" | "down" | "warn" | "muted" | null;

const MARGIN = 44;
const GAP = 10;
const FONTS = {
  body: path.join(process.cwd(), "lib/export/assets/DejaVuSans.ttf"),
  bold: path.join(process.cwd(), "lib/export/assets/DejaVuSans-Bold.ttf"),
  italic: path.join(process.cwd(), "lib/export/assets/DejaVuSans-Oblique.ttf"),
  serif: path.join(process.cwd(), "lib/export/assets/DejaVuSerif-Bold.ttf"),
};

export const manilaDate = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium" });
export const manilaTimestamp = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short", hour12: false,
});

const pesoFormat = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Centavos as pesos with two decimals, like "₱45,678.00". */
export const pesos = (centavos: number) => pesoFormat.format(centavos / 100);

/** The change from `previous` to `current` as a signed amount, toned green when it grew. */
export function change(current: number, previous: number, format: (value: number) => string = String): { text: string; tone: Tone } {
  const difference = current - previous;
  if (difference === 0) return { text: format(0), tone: null };
  return { text: `${difference > 0 ? "+" : "-"}${format(Math.abs(difference))}`, tone: difference > 0 ? "up" : "down" };
}

/** The percentage change, "▲ 12.5%", or "—" when there was nothing before to compare with. */
export function percentChange(current: number, previous: number): { text: string; tone: Tone } {
  if (previous === 0) return { text: current === 0 ? "0.0%" : "—", tone: null };
  const share = ((current - previous) / Math.abs(previous)) * 100;
  if (Math.abs(share) < 0.05) return { text: "0.0%", tone: null };
  return { text: `${share > 0 ? "▲" : "▼"} ${Math.abs(share).toFixed(1)}%`, tone: share > 0 ? "up" : "down" };
}

/** A table row: plain cells, or cells with a style ("total" is bold on a tint, "group" is a small heading row) and per-cell tones. */
export type Row = string[] | { cells: string[]; style?: "total" | "group"; tones?: Tone[] };

export type TableSpec = {
  head: string[];
  rows: Row[];
  /** Fractions of the table width. */
  widths: number[];
  /** Right-aligned columns. */
  right?: number[];
};

export type Kpi = { label: string; value: string; change?: { text: string; tone: Tone }; note?: string };

export type BrandedPdf = {
  doc: PDFKit.PDFDocument;
  /** Usable width between the margins. */
  width: number;
  /** Starts a new page when fewer than `height` points remain above the footer. */
  room: (height: number) => void;
  /** Writes one wrapped line of body text at the left margin. */
  line: (text: string, muted?: boolean) => void;
  /** The label-and-value card under the header (Period, Compared with, Prepared by, Generated). */
  meta: (items: { label: string; value: string }[]) => void;
  /** A row of up to four figure cards with their change against the previous period. */
  kpis: (items: Kpi[]) => void;
  /** A numbered section title with an optional muted description. */
  section: (title: string, description?: string) => void;
  /** A section title; numbered like `section` unless the document turned numbering off. */
  heading: (text: string) => void;
  /** A bordered table with a grey header row, repeated on each page it continues to. */
  table: (head: string[], rows: Row[], options: { widths: number[]; right?: number[] }) => void;
  /** Two titled tables side by side; stacked instead when they would not fit on one page. */
  pair: (left: TableSpec & { title: string; description?: string }, right: TableSpec & { title: string; description?: string }) => void;
  /** Adds the footer to every page, ends the document and returns the PDF bytes. */
  finish: () => Promise<Buffer>;
};

/**
 * The one template every exported document starts from (the layout of the Bren Raphael's Sales Report): A4,
 * the logo and name with the title block on the first page above a purple rule, a meta card, figure cards,
 * numbered sections, bordered tables, and a footer with the Philippine generation time and page numbers on
 * every page. Exports draw their body between the header and the footer and must not re-draw their own branding.
 */
/** The line at the foot of every page of every export. */
export const SYSTEM_GENERATED = "***This is a system generated report***";

export async function createBrandedPdf(
  { title, subtitle, now, numbered = true }: { title: string; subtitle?: string | string[]; now: Date; numbered?: boolean },
): Promise<BrandedPdf> {
  const logo = await sharp(path.join(process.cwd(), "public/images/brand/logo-ube-jam-halaya.jpeg"))
    .resize(240, 240, { fit: "contain", background: "#ffffff" }).png().toBuffer();
  const doc = new PDFDocument({
    size: "A4", margin: MARGIN, bufferPages: true, font: FONTS.body,
    info: { Title: `${BRAND.name} ${BRAND.line} - ${title}`, Author: `${BRAND.name} ${BRAND.line}`, CreationDate: now },
  });
  doc.registerFont("body", FONTS.body);
  doc.registerFont("bold", FONTS.bold);
  doc.registerFont("italic", FONTS.italic);
  doc.registerFont("serif", FONTS.serif);
  const chunks: Buffer[] = [];
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const width = doc.page.width - MARGIN * 2;
  const bottom = () => doc.page.height - 58;
  const toneColour = (tone: Tone | undefined, fallback: string = BRAND.ink) =>
    tone === "up" ? BRAND.up : tone === "down" ? BRAND.down : tone === "warn" ? BRAND.warn : tone === "muted" ? BRAND.muted : fallback;
  const label = (text: string, x: number, y: number, w: number, align: "left" | "right" = "left") =>
    doc.font("body").fontSize(6.8).fillColor(BRAND.muted).text(text.toUpperCase(), x, y, { width: w, align, characterSpacing: 0.6 });

  // The header, first page only (later pages carry the name and title in the footer, as the Sales Report does).
  const box = 48;
  doc.roundedRect(MARGIN, 34, box, box, 8).lineWidth(0.75).strokeColor(BRAND.rule).stroke();
  doc.image(logo, MARGIN + 5, 39, { width: box - 10 });
  doc.font("serif").fontSize(17).fillColor(BRAND.plum).text(BRAND.name, MARGIN + box + 12, 40, { lineBreak: false });
  doc.font("body").fontSize(7).fillColor(BRAND.purple)
    .text(BRAND.line.toUpperCase(), MARGIN + box + 12, 66, { characterSpacing: 1.4, lineBreak: false });
  doc.font("bold").fontSize(14).fillColor(BRAND.ink).text(title, MARGIN, 36, { width, align: "right", lineBreak: false });
  let headerBottom = 56;
  for (const text of [subtitle ?? []].flat()) {
    doc.font("body").fontSize(9).fillColor(BRAND.muted).text(text, MARGIN, headerBottom, { width, align: "right", lineBreak: false });
    headerBottom += 13;
  }
  const ruleY = Math.max(94, headerBottom + 8);
  doc.moveTo(MARGIN, ruleY).lineTo(MARGIN + width, ruleY).lineWidth(2).strokeColor(BRAND.purple).stroke();
  doc.x = MARGIN;
  doc.y = ruleY + 16;

  const room = (height: number) => {
    if (doc.y + height > bottom()) {
      doc.addPage();
      doc.x = MARGIN;
      doc.y = MARGIN;
    }
  };
  const line = (text: string, muted = false) => {
    doc.font("body").fontSize(9);
    room(doc.heightOfString(text, { width }) + 6);
    doc.fillColor(muted ? BRAND.muted : BRAND.ink).text(text, MARGIN, doc.y, { width });
    doc.moveDown(0.35);
  };

  const meta: BrandedPdf["meta"] = (items) => {
    if (items.length === 0) return;
    const pad = 12;
    const column = (width - pad * 2) / items.length;
    doc.font("body").fontSize(9.5);
    const valueHeight = Math.max(...items.map((item) => doc.heightOfString(item.value, { width: column - 10 })));
    const height = pad + 10 + 4 + valueHeight + pad;
    room(height + GAP);
    const y = doc.y;
    doc.roundedRect(MARGIN, y, width, height, 6).lineWidth(0.75).fillAndStroke(BRAND.panel, BRAND.rule);
    items.forEach((item, i) => {
      const x = MARGIN + pad + i * column;
      label(item.label, x, y + pad, column - 10);
      doc.font("body").fontSize(9.5).fillColor(BRAND.ink).text(item.value, x, y + pad + 14, { width: column - 10 });
    });
    doc.x = MARGIN;
    doc.y = y + height + GAP + 2;
  };

  const kpis: BrandedPdf["kpis"] = (items) => {
    for (let start = 0; start < items.length; start += 4) {
      const cards = items.slice(start, start + 4);
      const gap = 8;
      const cardWidth = (width - gap * 3) / 4;
      const inner = cardWidth - 20;
      const measure = (card: Kpi) => {
        let h = 10 + doc.font("body").fontSize(6.8).heightOfString(card.label.toUpperCase(), { width: inner, characterSpacing: 0.6 }) + 4;
        h += doc.font("bold").fontSize(15).heightOfString(card.value, { width: inner }) + 4;
        if (card.change) h += doc.font("body").fontSize(8).heightOfString(card.change.text, { width: inner });
        if (card.note) h += doc.font("body").fontSize(7.8).heightOfString(card.note, { width: inner });
        return h + 10;
      };
      const height = Math.max(...cards.map(measure));
      room(height + GAP);
      const y = doc.y;
      cards.forEach((card, i) => {
        const x = MARGIN + i * (cardWidth + gap);
        doc.roundedRect(x, y, cardWidth, height, 6).lineWidth(0.75).fillAndStroke("#ffffff", BRAND.rule);
        label(card.label, x + 10, y + 10, inner);
        doc.font("bold").fontSize(15).fillColor(BRAND.ink).text(card.value, x + 10, doc.y + 4, { width: inner });
        if (card.change) doc.font("body").fontSize(8).fillColor(toneColour(card.change.tone, BRAND.muted)).text(card.change.text, x + 10, doc.y + 2, { width: inner });
        if (card.note) doc.font("body").fontSize(7.8).fillColor(BRAND.muted).text(card.note, x + 10, doc.y, { width: inner });
      });
      doc.x = MARGIN;
      doc.y = y + height + GAP + 4;
    }
  };

  let sections = 0;
  const sectionHeight = (w: number, titleText: string, description?: string) => {
    const indent = numbered ? doc.font("bold").fontSize(12.5).widthOfString(`${sections + 1}.`) + 5 : 0;
    return doc.font("bold").fontSize(12.5).heightOfString(titleText, { width: w - indent })
      + (description ? 3 + doc.font("body").fontSize(8.5).heightOfString(description, { width: w }) : 0) + 8;
  };
  const drawSection = (titleText: string, description: string | undefined, x: number, w: number) => {
    let left = x;
    const y = doc.y;
    if (numbered) {
      sections += 1;
      const number = `${sections}.`;
      doc.font("bold").fontSize(12.5).fillColor(BRAND.purple).text(number, x, y, { lineBreak: false });
      left = x + doc.widthOfString(number) + 5;
    }
    doc.font("bold").fontSize(12.5).fillColor(BRAND.ink).text(titleText, left, y, { width: w - (left - x) });
    if (description) doc.font("body").fontSize(8.5).fillColor(BRAND.muted).text(description, x, doc.y + 3, { width: w });
    doc.y += 8;
  };
  const section: BrandedPdf["section"] = (titleText, description) => {
    room(sectionHeight(width, titleText, description) + 70);
    doc.y += 6;
    drawSection(titleText, description, MARGIN, width);
    doc.x = MARGIN;
  };
  const heading = (text: string) => section(text);

  const PAD_X = 8;
  const cellsOf = (row: Row) => Array.isArray(row) ? { cells: row, style: undefined, tones: [] as Tone[] } : { tones: [], ...row };
  const rowHeight = (cells: string[], columns: number[], kind: "head" | "row" | "total" | "group") => {
    const font = kind === "head" ? "body" : kind === "row" ? "body" : "bold";
    const size = kind === "head" ? 6.8 : 8.5;
    doc.font(font).fontSize(size);
    const text = kind === "group" ? [cells[0] ?? ""] : cells;
    const widthsFor = kind === "group" ? [columns.reduce((a, b) => a + b, 0)] : columns;
    return Math.max(...text.map((cell, i) => doc.heightOfString(kind === "head" || kind === "group" ? cell.toUpperCase() : cell,
      { width: widthsFor[i] - PAD_X * 2, characterSpacing: kind === "head" ? 0.6 : 0 }))) + (kind === "head" ? 14 : 13);
  };
  const tableHeight = (spec: TableSpec, w: number) => {
    const columns = spec.widths.map((fraction) => fraction * w);
    return rowHeight(spec.head, columns, "head")
      + spec.rows.reduce((sum, row) => { const r = cellsOf(row); return sum + rowHeight(r.cells, columns, r.style ?? "row"); }, 0);
  };
  const drawTable = (spec: TableSpec, x: number, w: number, breaks: boolean) => {
    const columns = spec.widths.map((fraction) => fraction * w);
    const right = spec.right ?? [];
    let top = doc.y;
    const close = () => {
      doc.roundedRect(x, top, w, doc.y - top, 5).lineWidth(0.75).strokeColor(BRAND.rule).stroke();
    };
    const separators = (y: number, height: number) => {
      let cx = x;
      for (const column of columns.slice(0, -1)) {
        cx += column;
        doc.moveTo(cx, y).lineTo(cx, y + height).lineWidth(0.5).strokeColor(BRAND.faint).stroke();
      }
    };
    const drawHead = () => {
      const height = rowHeight(spec.head, columns, "head");
      const y = doc.y;
      doc.save().roundedRect(x, y, w, height, 5).clip().rect(x, y, w, height).fill(BRAND.head).restore();
      let cx = x;
      spec.head.forEach((cell, i) => {
        label(cell, cx + PAD_X, y + 7, columns[i] - PAD_X * 2, right.includes(i) ? "right" : "left");
        cx += columns[i];
      });
      doc.moveTo(x, y + height).lineTo(x + w, y + height).lineWidth(0.75).strokeColor(BRAND.rule).stroke();
      doc.y = y + height;
    };
    drawHead();
    for (const raw of spec.rows) {
      const { cells, style, tones } = cellsOf(raw);
      const kind = style ?? "row";
      const height = rowHeight(cells, columns, kind);
      if (breaks && doc.y + height > bottom()) {
        close();
        doc.addPage();
        doc.y = MARGIN;
        top = doc.y;
        drawHead();
      }
      const y = doc.y;
      if (kind === "total") {
        doc.rect(x + 0.5, y, w - 1, height).fill(BRAND.tint);
        doc.moveTo(x, y).lineTo(x + w, y).lineWidth(1).strokeColor("#d4d4d8").stroke();
      }
      if (kind === "group") {
        doc.font("bold").fontSize(8.5).fillColor(BRAND.ink)
          .text((cells[0] ?? "").toUpperCase(), x + PAD_X, y + 6.5, { width: w - PAD_X * 2, characterSpacing: 0.5 });
      } else {
        separators(y, height);
        let cx = x;
        cells.forEach((cell, i) => {
          doc.font(kind === "total" ? "bold" : "body").fontSize(8.5).fillColor(toneColour(tones[i]))
            .text(cell, cx + PAD_X, y + 6.5, { width: columns[i] - PAD_X * 2, align: right.includes(i) ? "right" : "left" });
          cx += columns[i];
        });
      }
      doc.moveTo(x, y + height).lineTo(x + w, y + height).lineWidth(0.5).strokeColor(BRAND.rule).stroke();
      doc.y = y + height;
    }
    close();
    doc.x = MARGIN;
  };
  const table: BrandedPdf["table"] = (head, rows, { widths, right }) => {
    const spec = { head, rows, widths, right };
    // Keep short tables whole; long ones start once the header and a few rows fit.
    room(Math.min(tableHeight(spec, width), 120));
    drawTable(spec, MARGIN, width, true);
    doc.y += GAP + 4;
  };
  const pair: BrandedPdf["pair"] = (left, right) => {
    const gap = 16;
    const half = (width - gap) / 2;
    const heightOf = (spec: typeof left) => sectionHeight(half, spec.title, spec.description) + 6 + tableHeight(spec, half);
    const height = Math.max(heightOf(left), heightOf(right));
    if (height > bottom() - MARGIN) {
      for (const spec of [left, right]) { section(spec.title, spec.description); table(spec.head, spec.rows, spec); }
      return;
    }
    room(height + 6);
    doc.y += 6;
    const y = doc.y;
    let end = y;
    // Line the tables up when the titles or descriptions differ in height.
    const tableTop = y + Math.max(sectionHeight(half, left.title, left.description), sectionHeight(half, right.title, right.description));
    for (const [spec, x] of [[left, MARGIN], [right, MARGIN + half + gap]] as const) {
      doc.y = y;
      drawSection(spec.title, spec.description, x, half);
      doc.y = tableTop;
      drawTable(spec, x, half, false);
      end = Math.max(end, doc.y);
    }
    doc.x = MARGIN;
    doc.y = end + GAP + 4;
  };

  const finish = () => {
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      // Writing below the bottom margin would add a page, so lift it for the footer only.
      const margin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const y = doc.page.height - 36;
      // Every printable document says it came from the system: centered, italic, 10 pt (owner's request, 2026-12-08).
      doc.font("italic").fillColor(BRAND.muted).fontSize(10).text(SYSTEM_GENERATED, MARGIN, y - 16, { width, align: "center", lineBreak: false });
      doc.font("body").fillColor(BRAND.muted).fontSize(7.5)
        .text(`${BRAND.name} · ${title} · For internal use · Generated ${manilaTimestamp.format(now)} Philippine Time`, MARGIN, y, { width: width - 80, lineBreak: false })
        .text(`Page ${i + 1} of ${range.count}`, MARGIN + width - 80, y, { width: 80, align: "right", lineBreak: false });
      doc.page.margins.bottom = margin;
    }
    doc.end();
    return completed;
  };

  return { doc, width, room, line, meta, kpis, section, heading, table, pair, finish };
}

/** A PDF response; `inline` opens it in the browser's viewer (where it can be printed), otherwise it downloads. */
export function pdfResponse(pdf: Buffer, filename: string, { inline = false }: { inline?: boolean } = {}) {
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
