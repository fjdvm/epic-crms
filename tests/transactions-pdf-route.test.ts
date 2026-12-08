import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

import { buildLedger, type LedgerView } from "@/features/orders/transactions-ledger";

const mocks = vi.hoisted(() => ({ requireModule: vi.fn(), loadTransactions: vi.fn() }));
vi.mock("@/lib/portal/staff", () => ({ requireModule: mocks.requireModule }));
vi.mock("@/features/orders/transactions-load", () => ({ loadTransactions: mocks.loadTransactions }));

import { GET } from "@/app/api/transactions/pdf/route";

const now = new Date("2026-11-30T09:00:00Z"); // 5:00 PM in Philippine Time.
const request = (period = "7-days") => new Request(`http://localhost/api/transactions/pdf?period=${period}`);
const txn = (id: string, type: string, pesos: number, reference: string, at: string, status = "SUCCESSFUL") => ({
  id, type, status, amountInCentavos: pesos * 100, channelCode: type === "PAYMENT" ? "PH_GCASH" : null, channelCategory: null, referenceId: reference, createdAt: new Date(at),
});
const transactions = [
  txn("txn_1", "PAYMENT", 355, "order-5074", "2026-11-30T08:17:55Z"),
  txn("txn_3", "TOPUP", 1_000, "topupactivity-f47", "2026-11-29T14:16:09Z"),
  txn("txn_4", "PAYMENT", 999, "order-5070", "2026-11-28T01:00:00Z", "FAILED"),
];
const synced = new Date("2026-11-30T08:00:00Z");
const view = (overrides: Partial<LedgerView> = {}): LedgerView => ({
  entries: buildLedger(transactions, []), period: "7-days",
  xendit: { balanceInCentavos: 100_070_900, testMode: true, truncated: false, syncedAt: synced, syncedByName: "Mario Cruz", linesSyncedAt: synced },
  shopMovement: null, xenditStale: false, canSync: false, codRead: true, ...overrides,
});

async function readPdf(response: Response) {
  const data = new Uint8Array(await response.arrayBuffer());
  expect(new TextDecoder().decode(data.slice(0, 5))).toBe("%PDF-");
  const task = getDocument({ data, useSystemFonts: true });
  const pdf = await task.promise;
  try {
    const pages = await Promise.all(Array.from({ length: pdf.numPages }, async (_, index) => {
      const content = await (await pdf.getPage(index + 1)).getTextContent();
      return content.items.map((item) => "str" in item ? item.str : "").join(" ");
    }));
    return pages.join(" ");
  } finally {
    await task.destroy();
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  mocks.requireModule.mockResolvedValue({ role: "Staff/Employee", name: "Liza B." });
  mocks.loadTransactions.mockResolvedValue({ ok: true, toCollect: 0, refundsRead: true, ledger: view() });
});
afterEach(() => vi.useRealTimers());

it("checks the Payments Module, then gives a branded PDF of the period's ledger", async () => {
  const response = await GET(request());
  expect(mocks.requireModule).toHaveBeenCalledWith("Payments");
  expect(mocks.loadTransactions).toHaveBeenCalledWith("7-days", { manager: false, now });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/pdf");
  expect(response.headers.get("content-disposition")).toContain('filename="transactions-7-days-2026-11-30.pdf"');
  expect(response.headers.get("cache-control")).toBe("private, no-store");

  const text = await readPdf(response);
  expect(text).toContain("Transactions report");
  expect(text).toContain("Liza B.");
  expect(text).toContain("Nov 24, 2026 – Nov 30, 2026");
  expect(text).toContain("ONLINE PAYMENTS  ₱355.00  1 payment through Xendit");
  expect(text).toContain("Mario Cruz");
  expect(text).toContain("Top up   1   ₱1,000.00   0   0");
  expect(text).toContain("order-5074");
  expect(text).toContain("topupactivity-f47");
  expect(text).toContain("Failed");
  // No Top up money card: top-ups are only lines and a row in the summary.
  expect(text).not.toContain("TOP UP");
});

it("says what may be missing before the first sync and when refunds could not be read", async () => {
  mocks.loadTransactions.mockResolvedValue({
    ok: true, toCollect: 0, refundsRead: false, ledger: view({ xendit: null, xenditStale: true, period: "today" }),
  });
  const text = await readPdf(await GET(request("today")));
  expect(text).toContain("Not synced with Xendit yet");
  expect(text).toContain("Refunds could not be read");
});

it("falls back to 30 days for an unknown period, and answers 500 when the Orders cannot be read", async () => {
  mocks.requireModule.mockResolvedValue({ role: "CREOMS Manager", name: "Mario Cruz" });
  mocks.loadTransactions.mockResolvedValue({ ok: false });
  const response = await GET(request("forever"));
  expect(mocks.loadTransactions).toHaveBeenCalledWith("30-days", { manager: true, now });
  expect(response.status).toBe(500);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});
