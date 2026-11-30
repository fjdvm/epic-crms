import { z } from "zod";

/**
 * The Proof reader's shared shapes and comparison: what it reads off a transfer screenshot and how each detail is judged.
 * Payment proofs are retired (#826); the refund-proof reader on Returns (#614) is the one that reads now. It only writes
 * findings and never approves, rejects or changes anything. Staff still verify the real transfer.
 */
export type Finding = "Match" | "Mismatch" | "Missing" | "Needs Review";
export const FIELDS = ["amount", "date", "reference", "recipient", "accountNumber"] as const;
export type Field = (typeof FIELDS)[number];
export type Findings = Record<Field, { finding: Finding; read: string | null; expected: string | null }>;
export interface ReadFlags { reusedReferenceOrderIds: number[]; reusedImageProofIds: number[] }
export interface ProofRead { proofId: number; status: "read" | "needs-review"; findings: Findings; flags: ReadFlags; model: string | null }

/** What the model is asked for: only what is printed on the image. Nothing else about the Order or Customer goes with it. */
const fieldSchema = z.object({ value: z.string().nullable(), unclear: z.boolean() });
export const readSchema = z.object({
  amount: fieldSchema, date: fieldSchema, reference: fieldSchema, recipient: fieldSchema, accountNumber: fieldSchema,
});
export type ModelReading = z.infer<typeof readSchema>;

export interface ProofFacts {
  proofId: number; orderId: number; fileId: string; reference: string | null;
  totalInCentavos: number; orderPlacedAt: Date;
  accountName: string | null; accountNumber: string | null;
}

const norm = (v: string) => v.trim().toLowerCase().replace(/[\s-]/g, "");
const MASK = /[*•xX]{2,}|\.{3}/;
const missing = (expected: string | null) => ({ finding: "Missing" as const, read: null, expected });

function amountCentavos(value: string): number | null {
  const digits = value.replace(/[^\d.]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(digits)) return null;
  return Math.round(Number(digits) * 100);
}

/** A masked, unclear or unparseable detail is Needs Review and a hidden one Missing: never an assumed Match. */
export function compareReading(reading: ModelReading, facts: ProofFacts): Findings {
  const peso = (c: number) => `₱${(c / 100).toLocaleString("en-PH", { minimumFractionDigits: 2 })}`;
  const last4 = (v: string) => { const d = v.replace(/\D/g, ""); return d.length >= 4 ? d.slice(-4) : null; };
  const field = (key: Field, expected: string | null, judge: (read: string) => Finding | null) => {
    const { value, unclear } = reading[key];
    const read = value?.trim() || null;
    if (!read) return missing(expected);
    // Receipts mask the account number, so only its last four digits are compared; masking elsewhere is fine.
    if (key === "accountNumber") return { finding: (unclear ? null : judge(read)) ?? ("Needs Review" as const), read, expected };
    if (unclear || MASK.test(read)) return { finding: "Needs Review" as const, read, expected };
    return { finding: judge(read) ?? ("Needs Review" as const), read, expected };
  };
  return {
    amount: field("amount", peso(facts.totalInCentavos), r => { const c = amountCentavos(r); return c === null ? null : c === facts.totalInCentavos ? "Match" : "Mismatch"; }),
    date: field("date", `after ${facts.orderPlacedAt.toISOString().slice(0, 10)}`, r => {
      const d = new Date(r); if (Number.isNaN(d.getTime())) return null;
      // Receipts show a day, so the placing day itself is still fine.
      return d.getTime() >= Date.UTC(facts.orderPlacedAt.getUTCFullYear(), facts.orderPlacedAt.getUTCMonth(), facts.orderPlacedAt.getUTCDate()) - 86_400_000 ? "Match" : "Mismatch";
    }),
    reference: field("reference", facts.reference, r => facts.reference?.trim() ? (norm(r) === norm(facts.reference) ? "Match" : "Mismatch") : null),
    recipient: field("recipient", facts.accountName, r => facts.accountName?.trim() ? (norm(r) === norm(facts.accountName) ? "Match" : "Mismatch") : null),
    accountNumber: field("accountNumber", facts.accountNumber, r => { const a = last4(r), b = facts.accountNumber ? last4(facts.accountNumber) : null; return a && b ? (a === b ? "Match" : "Mismatch") : null; }),
  };
}

export const allNeedReview = (facts: ProofFacts): Findings =>
  Object.fromEntries(FIELDS.map(f => [f, { finding: "Needs Review", read: null, expected: null }])) as Findings;
