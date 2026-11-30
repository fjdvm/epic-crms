import type { Field, Finding, Findings, ReadFlags } from "./proof-reader";

/** One recorded change to a reading. The original stays in the Proof reader's row; these only add to it (#597). */
export interface ProofCorrection {
  kind: "correction" | "override";
  field: Field;
  /** The value Staff typed; null for an override. */
  value: string | null;
  originalValue: string | null;
  originalFinding: Finding;
  reason: string;
  by: string;
  at: Date;
}

/** What Staff see beside a proof: the Proof reader's stored result (#595). Reading it never calls the model. */
export interface ProofReadView {
  /** `pending` while the reader has not finished (or never ran); `needs-review` when the read failed. */
  status: "pending" | "read" | "needs-review";
  findings: Findings | null;
  flags: ReadFlags;
  /** Every correction and override, oldest first. The latest per field is what Staff are working from. */
  corrections: ProofCorrection[];
}

/** Compares a typed correction with what the Order expects, in the same words the reader used. */
export function rejudge(field: Field, value: string, expected: string | null): Finding {
  const v = value.trim();
  if (!v || !expected) return "Needs Review";
  const norm = (x: string) => x.trim().toLowerCase().replace(/[\s-]/g, "");
  if (field === "amount") {
    const a = Number(v.replace(/[^\d.]/g, "")), b = Number(expected.replace(/[^\d.]/g, ""));
    return Number.isFinite(a) && Number.isFinite(b) && v.replace(/[^\d.]/g, "") ? (Math.round(a * 100) === Math.round(b * 100) ? "Match" : "Mismatch") : "Needs Review";
  }
  if (field === "date") {
    const d = new Date(v), after = /\d{4}-\d{2}-\d{2}/.exec(expected)?.[0];
    if (Number.isNaN(d.getTime()) || !after) return "Needs Review";
    return d.getTime() >= new Date(after).getTime() - 86_400_000 ? "Match" : "Mismatch";
  }
  if (field === "accountNumber") {
    // Only the last four digits are compared: receipts mask the rest.
    const a = v.replace(/\D/g, ""), b = expected.replace(/\D/g, "");
    return a.length < 4 || b.length < 4 ? "Needs Review" : a.slice(-4) === b.slice(-4) ? "Match" : "Mismatch";
  }
  return norm(v) === norm(expected) ? "Match" : "Mismatch";
}
