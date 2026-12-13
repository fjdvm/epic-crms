/**
 * Where a Manager sends a refund by hand (owner's decision, 2026-12-13). Mirrors the storefront's
 * `lib/refunds/destination-for.ts`, which stores the same account on the refund when it opens: the account the Customer
 * gave on the request (a Return's refund details), else their saved refund account, else their account's contact number
 * as GCash under their name. Safe for the browser: no server imports.
 */
export interface RefundAccount {
  method: "gcash" | "maya" | "bank-transfer";
  accountName: string;
  accountNumber: string;
  bankName: string | null;
  /** Where it came from: given on this request, the saved refund account, or the account's contact number. */
  source: "request" | "saved" | "contact-number" | null;
}

const METHOD: Record<RefundAccount["method"], string> = { gcash: "GCash", maya: "Maya", "bank-transfer": "Bank transfer" };
const SOURCE: Record<NonNullable<RefundAccount["source"]>, string> = {
  request: "Given on the request", saved: "The Customer's saved refund account", "contact-number": "The Customer's account phone",
};

const mask = (number: string) => { const digits = number.replace(/[\s-]/g, ""); return `${"•".repeat(Math.max(digits.length - 4, 4))}${digits.slice(-4)}`; };

/** "GCash 09171234567"; masked, "GCash •••••••4567". */
export function accountLine(account: RefundAccount, full: boolean): string {
  const where = account.method === "bank-transfer" ? (account.bankName ?? METHOD[account.method]) : METHOD[account.method];
  return `${where} ${full ? account.accountNumber : mask(account.accountNumber)}`;
}

export const accountSourceLabel = (account: RefundAccount): string | null => (account.source ? SOURCE[account.source] : null);
