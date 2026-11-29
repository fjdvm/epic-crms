import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

import { change, createBrandedPdf, percentChange, pesos } from "@/lib/export/pdf-template";

describe("Branded PDF template", () => {
  it("ships the logo and font it draws", () => {
    expect(existsSync(path.join(process.cwd(), "public/images/brand/logo-ube-jam-halaya.jpeg"))).toBe(true);
    expect(existsSync(path.join(process.cwd(), "lib/export/assets/DejaVuSans.ttf"))).toBe(true);
  });

  it("brands every page and numbers the footer", async () => {
    const pdf = await createBrandedPdf({ title: "Test export", now: new Date("2026-10-24T17:30:00Z") });
    for (let i = 0; i < 90; i++) pdf.line(`Line ${i}`);
    const data = new Uint8Array(await pdf.finish());
    const doc = await getDocument({ data, useSystemFonts: true }).promise;
    expect(doc.numPages).toBeGreaterThan(1);
    for (let n = 1; n <= doc.numPages; n++) {
      const text = (await (await doc.getPage(n)).getTextContent()).items.map((item) => "str" in item ? item.str : "").join(" ");
      expect(text).toContain("Bren Raphael's");
      expect(text).toContain("Test export");
      expect(text).toContain("Generated Oct 25, 2026, 01:30");
      expect(text).toContain(`Page ${n} of ${doc.numPages}`);
    }
  });

  it("repeats a long table's header on each page it continues to, and draws cards, meta and side-by-side tables", async () => {
    const pdf = await createBrandedPdf({ title: "Sales Report", subtitle: ["Nov 1, 2026 – Nov 28, 2026"], now: new Date("2026-11-28T20:42:00Z") });
    pdf.meta([{ label: "Compared with", value: "Oct 4, 2026 – Oct 31, 2026" }, { label: "Generated", value: "Nov 29, 2026" }]);
    pdf.kpis([{ label: "Net sales", value: pesos(4567800), change: percentChange(4567800, 619500), note: "vs previous period" }]);
    pdf.section("Sales summary", "This period against the previous period of the same length");
    pdf.table(["Particulars", "Amount"], [
      ...Array.from({ length: 60 }, (_, i) => [`Row ${i}`, pesos(i * 100)]),
      { cells: ["Net sales", pesos(4567800)], style: "total" },
    ], { widths: [0.7, 0.3], right: [1] });
    const spec = { head: ["Channel", "Net sales"], rows: [["Store", "₱1.00"]], widths: [0.6, 0.4], right: [1] };
    pdf.pair({ title: "Sales by channel", ...spec }, { title: "Sales by payment method", ...spec });
    const data = new Uint8Array(await pdf.finish());
    const doc = await getDocument({ data, useSystemFonts: true }).promise;
    const pages = await Promise.all(Array.from({ length: doc.numPages }, async (_, i) =>
      (await (await doc.getPage(i + 1)).getTextContent()).items.map((item) => "str" in item ? item.str : "").join(" ")));
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages.slice(0, 2)) expect(page).toContain("PARTICUL");
    const all = pages.join(" ");
    for (const expected of ["Oct 4, 2026 – Oct 31, 2026", "₱45,678.00", "▲ 637.3%", "1.", "Sales summary", "Row 59", "Net sales", "2.", "Sales by channel", "3.", "Sales by payment method"]) {
      expect(all).toContain(expected);
    }
  });

  it("formats pesos and changes like the Sales Report", () => {
    expect(pesos(4567800)).toBe("₱45,678.00");
    expect(change(4567800, 619500, pesos)).toEqual({ text: "+₱39,483.00", tone: "up" });
    expect(change(0, 30000, pesos)).toEqual({ text: "-₱300.00", tone: "down" });
    expect(change(5, 5)).toEqual({ text: "0", tone: null });
    expect(percentChange(4567800, 619500)).toEqual({ text: "▲ 637.3%", tone: "up" });
    expect(percentChange(36, 40)).toEqual({ text: "▼ 10.0%", tone: "down" });
    expect(percentChange(5, 0)).toEqual({ text: "—", tone: null });
    expect(percentChange(2, 2)).toEqual({ text: "0.0%", tone: null });
  });
});
