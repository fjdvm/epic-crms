import { Suspense } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ReassignAllDialog } from "@/features/tickets/reassign-dialog";
import Link from "next/link";

import { mayReadTicketReport } from "@/features/reports/ticket-report";
import { shopRole } from "@/lib/portal/roles";
import { loadAssignableStaff } from "@/features/tickets/staffs";
import { NewTicketDialog } from "@/features/tickets/new-ticket-dialog";
import { BackgroundRefresh } from "@/features/orders/background-refresh";
import {
  TicketListSkeleton,
  TicketListView,
} from "@/features/tickets/ticket-list";
import { parseTicketParams } from "@/features/tickets/ticket-params";
import { TicketToolbar } from "@/features/tickets/ticket-toolbar";
import {
  listTicketFilterOptions,
  loadTickets,
  type TicketFilterOptions,
  type TicketListResult,
} from "@/features/tickets/tickets";
import { openEscalatedIds } from "@/features/tickets/escalate";
import { readServiceLevels } from "@/features/tickets/service-level-store";
import { crmsDatabase } from "@/lib/crms-db";
import { REPORTS_MODULE, TICKETS_MODULE } from "@/lib/portal/config";
import { heldModules, requireModule } from "@/lib/portal/staff";
import { ticketsDatabase } from "@/lib/tickets-db";
import { searchParamsKey } from "@/lib/search-params-key";
import { Skeleton } from "@/components/ui/skeleton";
import { ListToolbarSkeleton } from "@/components/shared/table-controls/table-toolbar";
import { returnDueHoldsBeforeRead } from "@/features/tickets/due-holds";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// Nothing here waits on the Portal or the database, so the page frame reaches the browser at once. The
// search box and filters sit outside the keyed part, so they stay put while typing; the list is keyed so a
// new tab, search, filter or page shows its skeleton at once instead of holding the old rows until the data lands.
export default async function TicketsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const raw = await searchParams;

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <BackgroundRefresh topics={["tickets"]} />
      <div className="flex shrink-0 items-center gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">
            Tickets
          </h1>
          <p className="text-sm leading-[normal] text-[#6e6680]">
            Every Ticket, claimed or not, and who claimed it. Each links to a
            customer, and to an order when it is about one. Click a row to see its
            details and assign it.
          </p>
        </div>
        <Suspense fallback={null}>
          <ReassignAllEntry />
        </Suspense>
        <Suspense fallback={null}>
          <ReportsEntry />
        </Suspense>
        <NewTicketDialog />
      </div>
      <Suspense
        fallback={<ListToolbarSkeleton menus={5} />}
      >
        <TicketToolbarData />
      </Suspense>
      <Suspense key={searchParamsKey(raw)} fallback={<TicketListSkeleton />}>
        <TicketsData raw={raw} />
      </Suspense>
    </div>
  );
}

/** Only a CREOMS Manager is offered "Reassign all"; Staff and Admin see no button. */
async function ReassignAllEntry() {
  const staff = await requireModule(TICKETS_MODULE);

  return shopRole(staff.role) === "manager" ? <ReassignAllDialog /> : null;
}

/** Manager and Admin who hold the Reports Module are offered the Ticket reports; Staff see no link. */
async function ReportsEntry() {
  const staff = await requireModule(TICKETS_MODULE);
  if (!mayReadTicketReport(staff.role) || !(await heldModules([REPORTS_MODULE])).includes(REPORTS_MODULE)) return null;

  return (
    <Link href="/tickets/reports" prefetch className="shrink-0 rounded-lg border border-[#e4e4e7] bg-white px-3.5 py-2 text-sm font-medium text-[#18181b]">
      Reports
    </Link>
  );
}

async function TicketToolbarData() {
  await requireModule(TICKETS_MODULE);

  let options: TicketFilterOptions = { categories: [], claimers: [] };

  try {
    options = await listTicketFilterOptions(ticketsDatabase());
  } catch (error) {
    console.error("Tickets could not read the filter choices", error);
  }

  return <TicketToolbar options={options} />;
}

async function TicketsData({ raw }: { raw: Awaited<SearchParams> }) {
  const staff = await requireModule(TICKETS_MODULE);
  const role = shopRole(staff.role);
  const parsed = parseTicketParams(raw);
  // Staff see only their own and unclaimed Tickets, so the Staffs tab is not theirs even by address.
  const params = role === "staff" && parsed.tab === "staffs" ? { ...parsed, tab: "open" as const, claimedBy: undefined } : parsed;

  const levels = await readServiceLevels(crmsDatabase);
  // The escalations are CREOMS's own; if they cannot be read the list still opens, without the badge.
  // crmsDatabase() itself throws when the connection setting is missing, so it is called inside the async wrapper.
  const escalatedIds = await (async () => openEscalatedIds(crmsDatabase()))().catch((error) => {
    console.error("Escalations could not be read", error);

    return [] as number[];
  });
  // Holds whose time has come count as Open in the tabs even when the storefront's scheduled job is late.
  await returnDueHoldsBeforeRead();
  const result: TicketListResult = levels
    ? await loadTickets(ticketsDatabase, { ...params, viewerId: staff.username, levels, escalatedIds })
    : { ok: false };

  if (!result.ok) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Tickets are temporarily unavailable</AlertTitle>
        <AlertDescription>
          CREOMS could not read the store&apos;s Tickets. Reload to try again;
          if it keeps happening, tell whoever maintains CREOMS.
        </AlertDescription>
      </Alert>
    );
  }

  const staffs = role === "staff" ? [] : await loadAssignableStaff(ticketsDatabase);
  const asked = Array.isArray(raw.ticket) ? raw.ticket[0] : raw.ticket;

  return (
    <TicketListView
      list={result.list}
      params={{ ...params, page: result.list.page }}
      viewer={{ id: staff.username, name: staff.name, role }}
      staffs={staffs}
      openId={asked && /^\d{1,9}$/.test(asked) ? Number(asked) : null}
    />
  );
}
