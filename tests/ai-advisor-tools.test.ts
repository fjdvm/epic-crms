import { describe, expect, it, vi } from "vitest";

const list = vi.hoisted(() => vi.fn());
vi.mock("@/features/customer-profiles/customers", async (original) => ({
  ...(await original<typeof import("@/features/customer-profiles/customers")>()), listCustomers: list,
}));

import { advisorTools, databaseData, type AdvisorData } from "@/features/ai-insights/advisor/tools";
import type { CustomerRow } from "@/features/customer-profiles/customers";

const maria: CustomerRow = {
  id: "c1", name: "Maria Santos", email: "maria@example.com", contactNumber: "09171234567", orders: 3, totalSpent: 150000,
  lastOrder: new Date("2026-09-01T02:00:00Z"), stage: "at-risk", cartHasItems: false, customerSince: new Date("2026-01-01T00:00:00Z"),
};
const order = {
  id: 12, createdAt: new Date("2026-11-28T02:00:00Z"), status: "packed", fulfillmentMethod: "delivery", paymentMethod: "gcash",
  lines: [{ product: "Ube Jam", size: "250 g", quantity: 2, price: 25000 }], subtotal: 50000, deliveryFee: 8000, discount: 0, total: 58000,
  address: { label: "Home", street: "1 Secret St", barangay: "B", city: "Quezon City", province: "Metro Manila", postalCode: "1100", country: "PH" },
  feedback: { rating: 2, comment: "Late. Call me on 0917 123 4567", createdAt: new Date("2026-11-29T02:00:00Z"), sentiment: null },
  paymentProof: { reference: "REF-998877", screenshot: "x", submittedAt: new Date("2026-11-28T03:00:00Z"), rejectedAt: null }, proofRejections: 0,
  paymentProofs: [], paymentLabel: "Paid", customer: { id: "c1", name: "Maria Santos" },
  paidBy: { id: "s1", name: "Rhea", at: new Date("2026-11-28T04:00:00Z") }, codCollection: null,
  packedBy: { id: "s2", name: "Ben", at: new Date("2026-11-29T04:00:00Z") }, deliveryPhotoFileId: null, deliveryPhotoRemovedAt: null,
};
const data = (over: Partial<AdvisorData> = {}): AdvisorData => ({
  findCustomers: async () => [maria], lapsedCustomers: async () => [maria],
  customerOrders: async () => [order as never], order: async (id) => (id === 12 ? (order as never) : null),
  products: async () => [{ scope: "all", place: null, product: "Ube Jam", size: null, units: 30, previousUnits: 20, value: 750000, orders: 25, previousOrders: 18, ratings: 4, ratingTotal: 18 }],
  stock: async () => [{ key: "1", name: "Ube Jam 250 g", available: 4, soldPerDay: 2, daysLeft: 2, unitsSold: 28, orderIds: [] }],
  figures: async () => ({ salesPesos: 9000, orders: 40, averageOrderPesos: 225, returningShare: 0.4, buyers: 30 }),
  tickets: async () => ({ open: 6, atRisk: 1, breaching: 1, ticketIds: [3] }),
  ...over,
});
type Run = (input: unknown) => Promise<unknown>;
const run = (tools: Record<string, unknown>, name: string, input: unknown) =>
  ((tools[name] as { execute: (i: unknown, o: unknown) => Promise<unknown> }).execute(input, { toolCallId: "t", messages: [] })) as ReturnType<Run>;

describe("the Advisor's look-ups", () => {
  it("are given only for the Modules the person holds", () => {
    expect(Object.keys(advisorTools(data(), ["Dashboard", "Orders"], [])).sort()).toEqual(["orderDetail", "periodFigures", "productDetail"]);
    expect(Object.keys(advisorTools(data(), ["Dashboard", "Customer Profiles", "Tickets"], [])).sort())
      .toEqual(["customerHistory", "findCustomers", "lapsedCustomers", "ticketTrends"]);
    expect(Object.keys(advisorTools(data(), ["Dashboard"], []))).toEqual([]);
  });

  it("never return a customer's email, phone, address or payment reference", async () => {
    const tools = advisorTools(data(), ["Customer Profiles", "Orders"], []);
    const out = JSON.stringify([
      await run(tools, "findCustomers", { query: "Maria" }), await run(tools, "lapsedCustomers", {}),
      await run(tools, "customerHistory", { id: "c1" }), await run(tools, "orderDetail", { orderNumber: "12" }),
    ]);
    expect(out).toContain("Maria Santos");
    expect(out).not.toContain("@");
    expect(out).not.toMatch(/0917/);
    expect(out).not.toContain("Secret St");
    expect(out).not.toContain("REF-998877");
    expect(out).toContain("/customer-profiles/c1");
    expect(out).toContain("/orders/12");
  });

  it("say an order was not found instead of guessing", async () => {
    const tools = advisorTools(data(), ["Orders"], []);
    expect(await run(tools, "orderDetail", { orderNumber: "#99999" })).toEqual({ found: false });
    expect(await run(tools, "orderDetail", { orderNumber: "abc" })).toEqual({ found: false });
  });

  it("keep each look-up and its input for the log", async () => {
    const used: { name: string; input: unknown }[] = [];
    const tools = advisorTools(data(), ["Orders"], used);
    await run(tools, "productDetail", { name: "ube jam" });
    expect(used).toEqual([{ name: "productDetail", input: { name: "ube jam" } }]);
  });

  it("find a product by part of its name, with its stock and a link", async () => {
    const tools = advisorTools(data(), ["Orders", "Products & Stocks"], []);
    expect(await run(tools, "productDetail", { name: "ube jam" })).toMatchObject({
      found: true, products: [{ product: "Ube Jam", last30Days: { units: 30, previousUnits: 20 } }], stock: [{ name: "Ube Jam 250 g", available: 4 }],
    });
  });

  it("report a failed read as unavailable, never as zero", async () => {
    const tools = advisorTools(data({ tickets: async () => { throw new Error("down"); } }), ["Tickets"], []);
    expect(await run(tools, "ticketTrends", {})).toEqual({ unavailable: true });
  });
});

describe("the database look-ups", () => {
  it("search customers by name only, never by email or phone", async () => {
    list.mockResolvedValue({ rows: [] });
    await databaseData({ source: {} as never, crms: {} as never }).findCustomers("0917");
    expect(list.mock.calls[0][1]).toMatchObject({ search: "0917", searchNameOnly: true });
  });
});
