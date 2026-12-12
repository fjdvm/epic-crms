import { BackButton } from "@/components/shared/back-button";
import { PeriodPickerSkeleton } from "@/features/dashboard/period-navigation";
import { FulfilmentReportSkeleton } from "@/features/reports/fulfilment-report-view";

/** Static chrome renders as-is; only the figures are skeleton. */
export default function Loading() {
  return (
    <div className="flex flex-col gap-4 px-4 py-5 sm:px-8">
      <BackButton href="/delivery" label="Delivery" />
      <h1 className="text-2xl font-semibold leading-[normal] text-[#18181b]">Delivery reports</h1>
      <PeriodPickerSkeleton />
      <FulfilmentReportSkeleton />
    </div>
  );
}
