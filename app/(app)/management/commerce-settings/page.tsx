import { crmsDatabase } from "@/lib/crms-db";
import { FreeDeliveryForm } from "@/features/management/free-delivery-form";
import { loadFreeDeliveryThreshold } from "@/features/management/free-delivery-threshold";
import { SeniorPwdDiscountForm } from "@/features/management/senior-pwd-discount-form";
import { loadSeniorPwdDiscount } from "@/features/management/senior-pwd-discount";
import { CommerceSettingsFrame } from "@/features/management/commerce-settings-frame";
import { PaymentWindowForm } from "@/features/management/payment-window-form";
import { loadPaymentWindow } from "@/features/management/payment-window";
import { AutomaticChecksForm } from "@/features/management/automatic-checks-form";
import { ServiceLevelsForm } from "@/features/management/service-levels-form";
import { SettingsGroup } from "@/features/management/settings-card";
import { loadAutomaticChecks } from "@/features/settings/automatic-checks";
import { currentTargets } from "@/features/tickets/service-level-store";
import { requireManagement } from "@/lib/portal/staff";
import { HolidaysCard } from "@/features/management/holidays-card";
import { WorkingHoursForm } from "@/features/management/working-hours-form";
import { ensureHolidays, loadHolidays, loadWorkingHours } from "@/features/management/working-hours";

// Payment accounts and the method switches are hidden (owner's decision, 2026-12-01): GCash, Maya and bank Orders are paid on
// Xendit's page from checkout, so nothing a Customer sees reads them. Their code and saved rows are kept.
// The server refuses anyone but a Manager-level Role (CEO and VP included) holding the Management Module; hiding the link is not the gate.
export default async function CommerceSettingsPage() {
  await requireManagement();
  const db = crmsDatabase();
  // The year's holidays are fetched the first time they are missing; a failure leaves the saved list.
  await ensureHolidays(db).catch((error) => console.error("Holidays could not be fetched", error));
  const [threshold, discount, targets, checks, paymentWindow, week, holidays] = await Promise.all([
    loadFreeDeliveryThreshold(db).catch(() => null),
    loadSeniorPwdDiscount(db).catch(() => null),
    currentTargets(db).catch(() => null),
    loadAutomaticChecks(db).catch(() => null),
    loadPaymentWindow(db).catch(() => null),
    loadWorkingHours(db).catch(() => null),
    loadHolidays(db).catch(() => null),
  ]);

  return (
    <CommerceSettingsFrame>
      {/* Two equal-height cards per row, so each row's Save buttons sit level. */}
      <SettingsGroup title="Orders">
        <div className="grid grid-cols-2 gap-5">
          <FreeDeliveryForm currentInCentavos={threshold} />
          <PaymentWindowForm currentHours={paymentWindow} />
        </div>
      </SettingsGroup>
      <SettingsGroup title="Discounts and tickets">
        <div className="grid grid-cols-2 gap-5">
          <SeniorPwdDiscountForm current={discount} />
          <ServiceLevelsForm current={targets} />
        </div>
      </SettingsGroup>
      <SettingsGroup title="Working hours and AI replies">
        <div className="grid grid-cols-2 gap-5">
          <WorkingHoursForm current={week} />
          <HolidaysCard holidays={holidays} />
        </div>
      </SettingsGroup>
      <SettingsGroup title="Checks and alerts">
        <AutomaticChecksForm initial={checks} />
      </SettingsGroup>
    </CommerceSettingsFrame>
  );
}
