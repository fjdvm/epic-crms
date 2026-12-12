import { BackButton } from "@/components/shared/back-button";
import { notFound } from "next/navigation";
import { ComplaintThemesView } from "@/features/feedback/themes-view";
import { parseFilters } from "@/features/feedback/filters";
import { DateRangeFilter } from "@/features/dashboard/date-range-filter";
import { FEEDBACK_MODULE } from "@/lib/portal/config";
import { requireModule } from "@/lib/portal/staff";
import { shopRole } from "@/lib/portal/roles";
import { AiPill } from "@/components/ui/ai-mark";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// Staff and Manager-level Roles (Admin included) make, refresh and read them alike (owner's decision, 2026-11-30).
export default async function ComplaintThemesPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireModule(FEEDBACK_MODULE);
  const role = shopRole(staff.role);
  if (role === null) notFound();
  const { from, to } = parseFilters(await searchParams);
  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <div className="shrink-0 space-y-1">
        <BackButton href="/dashboard/ai-insights?category=feedback" label="AI insights" />
        <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Complaint themes <AiPill className="ml-1 align-middle text-[#5b2a86]">AI</AiPill></h1>
        <p className="text-sm text-[#6e6680]">AI reads the period&apos;s tickets, returns and feedback and groups the same problems. Made when you open this page, not on a timer.</p>
      </div>
      <DateRangeFilter key={`${from ?? ""}~${to ?? ""}`} path="/dashboard/ai-insights/complaint-themes" from={from} to={to} />
      <ComplaintThemesView from={from} to={to} canRefresh />
    </div>
  );
}
