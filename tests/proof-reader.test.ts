import { describe, expect, it } from "vitest";

import { compareReading, type ProofFacts, type ModelReading } from "@/features/orders/proof-reader";

// The shared comparison the refund-proof reader uses (#614); payment proofs themselves are retired (#826).
const facts: ProofFacts = {
  proofId: 7, orderId: 40, fileId: "f7", reference: "REF 123", totalInCentavos: 150_000,
  orderPlacedAt: new Date("2026-11-10T02:00:00Z"), accountName: "Juan Dela Cruz", accountNumber: "0917 123 4567",
};
const f = (value: string | null, unclear = false) => ({ value, unclear });
const clean: ModelReading = {
  amount: f("1,500.00"), date: f("2026-11-11"), reference: f("ref123"), recipient: f("JUAN DELA CRUZ"), accountNumber: f("09171234567"),
};

describe("comparing what the Proof reader saw", () => {
  it("matches clean readings, ignoring case, spaces and thousands separators", () => {
    const r = compareReading(clean, facts);
    expect(Object.values(r).map(x => x.finding)).toEqual(["Match", "Match", "Match", "Match", "Match"]);
  });
  it("flags real mismatches", () => {
    const r = compareReading({ ...clean, amount: f("1,400.00"), recipient: f("Maria Santos"), date: f("2026-11-01") }, facts);
    expect([r.amount.finding, r.recipient.finding, r.date.finding]).toEqual(["Mismatch", "Mismatch", "Mismatch"]);
  });
  it("never assumes a Match for a masked, unclear or unparseable field, and reports a hidden one as Missing", () => {
    const r = compareReading({ ...clean, reference: f("REF 123", true), amount: f("about fifteen hundred"), recipient: f(null) }, facts);
    expect(r.reference.finding).toBe("Needs Review");
    expect(r.amount.finding).toBe("Needs Review");
    expect(r.recipient.finding).toBe("Missing");
  });
});

it("compares only the last four digits of the account number", () => {
  const judge = (v: string | null, unclear = false) => compareReading({ ...clean, accountNumber: { value: v, unclear } }, facts).accountNumber.finding;
  expect(judge("0917 *** 4567")).toBe("Match");
  expect(judge("********4567")).toBe("Match");
  expect(judge("0917 *** 9999")).toBe("Mismatch");
  expect(judge("09** *** **")).toBe("Needs Review");
  expect(judge("****4567", true)).toBe("Needs Review");
  expect(judge(null)).toBe("Missing");
});
