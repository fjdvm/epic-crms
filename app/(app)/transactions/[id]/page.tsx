import { notFound } from "next/navigation";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { BackButton } from "@/components/shared/back-button";
import { transactionOrder } from "@/features/orders/transaction-detail";
import { CodTransactionView, XenditTransactionView } from "@/features/orders/transaction-detail-view";
import { parseTransactionKey } from "@/features/orders/transaction-key";
import { COD_ENABLED } from "@/features/orders/payment-methods";
import { orderIdFromReference } from "@/features/orders/transactions-ledger";
import { database } from "@/lib/db";
import { PAYMENTS_MODULE } from "@/lib/portal/config";
import { requireModule } from "@/lib/portal/staff";
import { readXenditTransaction } from "@/lib/storefront";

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
    // Cash on Delivery is hidden for now (2026-12-06).
    if (!COD_ENABLED) notFound();
    const order = await transactionOrder(database(), key.orderId);
    if (!order?.cod) notFound();
    return <Frame><CodTransactionView order={{ ...order, cod: order.cod }} /></Frame>;
  }

  const read = await readXenditTransaction(key.id);
  if (!read.ok && read.reason === "not-found") notFound();
  if (!read.ok) {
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
