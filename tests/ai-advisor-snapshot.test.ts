import { describe, expect, it } from "vitest";

import { buildSnapshot, SNAPSHOT_MAX } from "@/features/ai-insights/advisor/snapshot";
import { emptyStats, type Insight, type ProductFigures } from "@/features/ai-insights/insights";
import type { InsightRun } from "@/features/ai-insights/run";

const insight = (key: string, module: string, headline: string): Insight => ({
  key, category: "payments", module, priority: "high", confidence: "high", confidenceReason: "", headline, basedOn: "", steps: [],
  numbers: { orders: 2 }, records: [], action: { label: "Open Orders", href: "/orders?status=confirmed" }, nextStep: "Remind them.",
});
const product = (name: string, units: number): ProductFigures => ({
  scope: "all", place: null, product: name, size: null, units, previousUnits: 1, value: units * 10000, orders: units, previousOrders: 1, ratings: 0, ratingTotal: 0,
});
const run = (days: 7 | 30, extra: Partial<InsightRun> = {}): InsightRun => ({
  id: days, days, createdAt: "2026-11-29T22:00:00Z", periodStart: "", periodEnd: "", enoughData: true, orders: 42,
  stats: { ...emptyStats(), orders: { value: 42, note: "up from 30" }, openTickets: { value: 5, note: "2 overdue" } },
  areas: [], unmapped: 0, products: [product("Ube Jam", 30), product("Ube Halaya", 12)],
  insights: [insight("pay", "Payments", "2 unpaid Orders cancel soon"), insight("tix", "Tickets", "Tickets wait longer")],
  summary: "A good week.", summaryConfidence: "high", ...extra,
});
const facts = { stock: [{ key: "1", name: "Ube Jam 250 g", available: 4, soldPerDay: 2, daysLeft: 2, unitsSold: 28, orderIds: [] }],
  expiring: { orders: 2, value: 50000, orderIds: [7, 8], soonestHours: 3 }, sla: { atRisk: 1, breaching: 1, ticketIds: [3], open: 6 } };
const all = ["Orders", "Payments", "Fulfilment", "Returns", "Tickets", "Feedback"];

describe("the Advisor's shop snapshot", () => {
  it("has both periods and right now, with the figures, summary, cards and top products", () => {
    const text = buildSnapshot({ runs: { 7: run(7), 30: run(30) }, now: facts, modules: all, today: "Mon, 30 Nov 2026" });
    expect(text).toContain("## Last 7 days");
    expect(text).toContain("## Last 30 days");
    expect(text).toContain("## Right now");
    expect(text).toContain("A good week.");
    expect(text).toContain("2 unpaid Orders cancel soon");
    expect(text).toContain("/orders?status=confirmed");
    expect(text).toContain("Ube Jam");
    expect(text).toContain("Ube Jam 250 g");
  });

  it("leaves out cards, figures and right-now facts from Modules the person does not hold", () => {
    const text = buildSnapshot({ runs: { 7: run(7), 30: null }, now: facts, modules: ["Payments"], today: "Mon, 30 Nov 2026" });
    expect(text).toContain("2 unpaid Orders cancel soon");
    expect(text).not.toContain("Tickets wait longer");
    expect(text).not.toContain("Ube Halaya");
    expect(text).not.toContain("Ube Jam 250 g");
    expect(text).not.toMatch(/Open tickets: 5/i);
  });

  it("says plainly when a period has no run yet", () => {
    const text = buildSnapshot({ runs: { 7: null, 30: null }, now: null, modules: all, today: "Mon, 30 Nov 2026" });
    expect(text.match(/No AI insights run yet for this period\./g)).toHaveLength(2);
  });

  it("masks email addresses and phone numbers", () => {
    const leaky = run(7, { insights: [insight("pay", "Payments", "Call maria@example.com on 0917 123 4567")] });
    const text = buildSnapshot({ runs: { 7: leaky, 30: null }, now: null, modules: all, today: "Mon, 30 Nov 2026" });
    expect(text).not.toContain("@");
    expect(text).not.toMatch(/0917/);
  });

  it("stays within its size cap", () => {
    const many = run(30, { products: Array.from({ length: 2000 }, (_, n) => product(`Product ${n} with a long name`, n)) });
    expect(buildSnapshot({ runs: { 7: run(7), 30: many }, now: facts, modules: all, today: "Mon, 30 Nov 2026" }).length).toBeLessThanOrEqual(SNAPSHOT_MAX);
  });
});

describe("dates in the snapshot", () => {
  it("survive the number mask", () => {
    const text = buildSnapshot({ runs: { 7: run(7), 30: null }, now: null, modules: all, today: "Mon, 30 Nov 2026" });
    expect(text).toContain("Today is Mon, 30 Nov 2026");
    expect(text).toMatch(/Updated Mon, Nov 30, 2026/);
  });
});
