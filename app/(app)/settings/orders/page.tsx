import { CartLimitForm } from "@/features/management/cart-limit-form";
import { loadCartLimit } from "@/features/management/cart-limit";
import { FreeDeliveryForm } from "@/features/management/free-delivery-form";
import { loadFreeDeliveryThreshold } from "@/features/management/free-delivery-threshold";
import { PaymentWindowForm } from "@/features/management/payment-window-form";
import { loadPaymentWindow } from "@/features/management/payment-window";
import { SettingsSection } from "@/features/settings/settings-frame";
import { crmsDatabase } from "@/lib/crms-db";
import { requireManagement } from "@/lib/portal/staff";

// Payment accounts and the method switches are hidden (owner's decision, 2026-12-01): GCash, Maya and bank Orders are paid on
// Xendit's page from checkout, so nothing a Customer sees reads them. Their code and saved rows are kept.
// The server refuses anyone but a Manager-level Role holding the Management Module; hiding the tab is not the gate.
export default async function OrderSettingsPage() {
  await requireManagement();
  const db = crmsDatabase();
  const [threshold, paymentWindow, cartLimit] = await Promise.all([
    loadFreeDeliveryThreshold(db).catch(() => null),
    loadPaymentWindow(db).catch(() => null),
    loadCartLimit(db).catch(() => null),
  ]);

  return (
    <SettingsSection title="Orders" description="When delivery is free, how long a Customer has to pay an Online payment Order, and the most of one item a Cart can hold.">
      {/* Equal-height cards, so their Save buttons sit level. */}
      <div className="grid grid-cols-3 gap-5">
        <FreeDeliveryForm currentInCentavos={threshold} />
        <PaymentWindowForm currentHours={paymentWindow} />
        <CartLimitForm currentLimit={cartLimit} />
      </div>
    </SettingsSection>
  );
}
