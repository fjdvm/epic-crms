import { redirect } from "next/navigation";
import { shopRole } from "@/lib/portal/roles";
import { Suspense } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ReturnListView, type ReturnListParams } from "@/features/returns/return-list";
import { ReturnsSkeleton } from "@/features/returns/returns-skeleton";
import { PageHeader } from "./page-header";
import { loadRefundRequests, loadReturnStats, RETURN_TABS, tabCount, type ReturnTab } from "@/features/returns/returns";
import { currentAutomaticChecks } from "@/features/settings/automatic-checks-server";
import { loadReturnFlags } from "@/features/returns/return-flags";
import { crmsDatabase } from "@/lib/crms-db";
import { ticketsDatabase } from "@/lib/tickets-db";
import { RETURNS_MODULE } from "@/lib/portal/config";
import { requireModule } from "@/lib/portal/staff";

/** Tabs from before Returns became refund-only (bookmarks, old links), mapped to where those Returns now sit. */
const OLD_TABS: Record<string, ReturnTab> = { requested: "pending", approved: "pending", "goods received": "pending", replaced: "all" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

// Nothing here waits on the Portal or the database, so the header and skeleton reach the browser at once.
export default async function ReturnsPage({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  const tab = RETURN_TABS.find((t) => t === first(raw.tab)) ?? OLD_TABS[first(raw.tab)] ?? "pending";
  const page = Math.max(1, Number.parseInt(first(raw.page), 10) || 1);

  const params = { tab, page };

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <PageHeader />
      {/* Keyed so switching tab or page shows the skeleton at once instead of holding the old tab until the data lands. */}
      <Suspense key={`${tab}:${page}`} fallback={<ReturnsSkeleton params={params} />}>
        <ReturnsData params={params} />
      </Suspense>
    </div>
  );
}

async function ReturnsData({ params }: { params: ReturnListParams }) {
  const staff = await requireModule(RETURNS_MODULE);
  // Refund requests are for Manager-level Roles only (owner's decision, 2026-12-13).
  if (shopRole(staff.role) !== "manager") redirect("/");

  const [result, stats] = await Promise.all([
    loadRefundRequests(ticketsDatabase, crmsDatabase, { tab: params.tab, page: params.page }),
    loadReturnStats(ticketsDatabase),
  ]);

  if (!result.ok) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Returns are temporarily unavailable</AlertTitle>
        <AlertDescription>
          CREOMS could not read the store&apos;s Returns. Reload to try again; if it keeps happening, tell whoever
          maintains CREOMS.
        </AlertDescription>
      </Alert>
    );
  }

  // A flag only informs Staff; if it cannot be read, the list is still usable without it.
  const flags = await loadReturnFlags(ticketsDatabase(), crmsDatabase(), result.list.rows.filter((row) => row.id > 0).map((row) => row.id), (await currentAutomaticChecks()).returns).catch((error) => {
    console.error("Return flags could not be read", error);

    return undefined;
  });

  return (
    <ReturnListView
      flags={flags}
      list={result.list}
      // Open requests counts the cancellations' refund requests too: everything under Pending.
      stats={stats.ok ? { ...stats.stats, openReturns: tabCount(result.list.counts, "pending") } : null}
      params={{ tab: params.tab, page: result.list.page }}
    />
  );
}
