import { BackButton } from "@/components/shared/back-button";
import { redirect } from "next/navigation";

import { PERIOD_PRESETS, resolvePeriod } from "@/features/dashboard/period";
import { PeriodPicker } from "@/features/dashboard/period-navigation";
import { DeliveryReportFigures, DeliveryReportPeriods } from "@/features/reports/delivery-report-periods";
import { loadFulfilmentReport, mayReadFulfilmentReport } from "@/features/reports/fulfilment-report";
import { FULFILMENT_MODULE, NO_ACCESS_PATH } from "@/lib/portal/config";
import { requireModule } from "@/lib/portal/staff";
import { ticketsDatabase } from "@/lib/tickets-db";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Access: CREOMS Manager (CEO and VP included), Admin (view). Staff are sent to the no-access page.
 * The figures stream in and later period clicks switch on the client, so the page never re-renders for a period.
 */
export default async function FulfilmentReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireModule(FULFILMENT_MODULE);
  if (!mayReadFulfilmentReport(staff.role)) redirect(NO_ACCESS_PATH);

  const raw = (await searchParams).period;
  const preset = PERIOD_PRESETS.find((p) => p === (Array.isArray(raw) ? raw[0] : raw)) ?? "7-days";
  const report = loadFulfilmentReport(ticketsDatabase, { role: staff.role, period: resolvePeriod(preset, new Date()) });

  return (
    <DeliveryReportPeriods preset={preset} report={report}>
      <div className="flex flex-col gap-4 px-4 py-5 sm:px-8">
        <BackButton href="/delivery" label="Delivery" />
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold leading-[normal] text-[#18181b]">Delivery reports</h1>
          <p className="text-sm leading-[normal] text-[#71717a]">How fast and how reliably Orders reach Customers.</p>
        </div>
        <PeriodPicker />
        <DeliveryReportFigures />
      </div>
    </DeliveryReportPeriods>
  );
}
