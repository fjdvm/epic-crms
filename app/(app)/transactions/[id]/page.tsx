import { notFound } from "next/navigation";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { BackButton } from "@/components/shared/back-button";
import { transactionOrder } from "@/features/orders/transaction-detail";
import { loadPaidInvoice } from "@/features/orders/online-payments";
import { CodTransactionView, InvoiceTransactionView, XenditTransactionView } from "@/features/orders/transaction-detail-view";
import { parseTransactionKey } from "@/features/orders/transaction-key";
import { COD_ENABLED } from "@/features/orders/payment-methods";
import { orderIdFromReference } from "@/features/orders/transactions-ledger";
import { loadSavedLine, savedPaymentLineId } from "@/features/orders/xendit-log";
import { crmsDatabase } from "@/lib/crms-db";
import { database } from "@/lib/db";
import { PAYMENTS_MODULE } from "@/lib/portal/config";
import { requireModule } from "@/lib/portal/staff";
import { readXenditTransaction, type XenditTransaction, type XenditTransactionDetail } from "@/lib/storefront";

/** A saved line in the transaction page's shape: what only Xendit's live read has is left empty. */
const savedDetail = (t: XenditTransaction): XenditTransactionDetail => ({
  ...t, productId: null, accountIdentifier: null, netAmountInCentavos: null, settlementStatus: null, estimatedSettlementAt: null,
  updatedAt: null, fee: null, paymentRequestId: null, captureId: null, paymentLinkId: null, reusablePaymentLinkId: null,
});

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-[calc(100vh-4rem)] overflow-y-auto px-8 py-7">
      <div className="space-y-5">
        <div className="space-y-2">
          <BackButton href="/transactions" label="Transactions" />
          <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Transaction</h1>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * One line of the All transactions ledger, like Xendit's transaction screen: a Xendit transaction read live through
 * the storefront, or Cash on Delivery collected on delivery. Read-only: Staff and Managers with Payments open it.
 */
export default async function TransactionPage({ params }: PageProps<"/transactions/[id]">) {
  await requireModule(PAYMENTS_MODULE);
  const key = parseTransactionKey(decodeURIComponent((await params).id));
  if (!key) notFound();

  if (key.kind === "cod") {
    // Cash on Delivery is hidden while COD_ENABLED is off (on since 2026-12-08).
    if (!COD_ENABLED) notFound();
    const order = await transactionOrder(database(), key.orderId);
    if (!order?.cod) notFound();
    return <Frame><CodTransactionView order={{ ...order, cod: order.cod }} /></Frame>;
  }

  if (key.kind === "invoice") {
    // An online payment from the shop's own records: never calls Xendit, so it opens even while Xendit is down.
    const invoice = await loadPaidInvoice(database(), key.invoiceId);
    if (!invoice) notFound();
    const [order, xenditLineId] = await Promise.all([
      transactionOrder(database(), invoice.orderId).catch(() => null),
      savedPaymentLineId(crmsDatabase(), invoice.orderId).catch(() => null),
    ]);
    return <Frame><InvoiceTransactionView invoice={invoice} order={order} xenditLineId={xenditLineId} /></Frame>;
  }

  const read = await readXenditTransaction(key.id);
  if (!read.ok && read.reason === "not-found") notFound();
  if (!read.ok) {
    // Xendit is busy or down: show the line as the shop saved it at the last sync, without Xendit's fees and settlement.
    const saved = await loadSavedLine(crmsDatabase(), key.id).catch(() => null);
    if (saved) {
      const savedOrderId = orderIdFromReference(saved.referenceId);
      const savedOrder = savedOrderId ? await transactionOrder(database(), savedOrderId).catch(() => null) : null;
      return (
        <Frame>
          <Alert>
            <AlertTitle>Showing the shop&apos;s saved copy</AlertTitle>
            <AlertDescription>Xendit could not be reached just now, so fees and settlement are missing. Reload to try again.</AlertDescription>
          </Alert>
          <XenditTransactionView transaction={savedDetail(saved)} payment={null} testMode={false} order={savedOrder} />
        </Frame>
      );
    }
    return (
      <Frame>
        <Alert variant="destructive">
          <AlertTitle>Xendit could not be reached</AlertTitle>
          <AlertDescription>This transaction&apos;s details come from Xendit. Reload to try again.</AlertDescription>
        </Alert>
      </Frame>
    );
  }
  const orderId = orderIdFromReference(read.transaction.referenceId);
  const order = orderId ? await transactionOrder(database(), orderId).catch(() => null) : null;
  return <Frame><XenditTransactionView transaction={read.transaction} payment={read.payment} testMode={read.testMode} order={order} /></Frame>;
}
