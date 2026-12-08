import { loadTransactions } from "@/features/orders/transactions-load";
import { transactionsPdf } from "@/features/orders/transactions-pdf";
import { parseTransactionPeriod } from "@/features/orders/transactions-ledger";
import { pdfResponse } from "@/lib/export/pdf-template";
import { PAYMENTS_MODULE } from "@/lib/portal/config";
import { shopRole } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";

export const runtime = "nodejs";

/**
 * The Transactions report for the chosen period, as a PDF to print or keep. Access (the Payments Module) is checked
 * before anything is read; it shows the same ledger the page does and never reads Xendit itself.
 */
export async function GET(request: Request) {
  const staff = await requireModule(PAYMENTS_MODULE);
  const period = parseTransactionPeriod(new URL(request.url).searchParams.get("period"));
  const now = new Date();
  let pdf: Buffer;
  try {
    const loaded = await loadTransactions(period, { manager: shopRole(staff.role) === "manager", now });
    if (!loaded.ok) throw new Error("The Orders could not be read");
    pdf = await transactionsPdf(loaded.ledger, { now, preparedBy: staff.name, toCollect: loaded.toCollect, refundsRead: loaded.refundsRead });
  } catch (error) {
    console.error("Transactions PDF could not be made", error);
    return new Response("The Transactions report could not be made.", { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
  const date = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return pdfResponse(pdf, `transactions-${period}-${date}.pdf`);
}
