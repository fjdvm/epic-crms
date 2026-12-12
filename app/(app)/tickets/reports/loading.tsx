import { BackButton } from "@/components/shared/back-button";
import { PeriodPickerSkeleton } from "@/features/dashboard/period-navigation";
import { TicketReportSkeleton } from "@/features/reports/ticket-report-view";

/** Static chrome renders as-is; only the figures are skeleton. */
export default function Loading() {
  return (
    <div className="flex flex-col gap-4 px-4 py-5 sm:px-8">
      <BackButton href="/tickets" label="Tickets" />
      <h1 className="text-2xl font-semibold leading-[normal] text-[#18181b]">Ticket reports</h1>
      <PeriodPickerSkeleton />
      <TicketReportSkeleton />
    </div>
  );
}
