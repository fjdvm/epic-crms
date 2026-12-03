import { Suspense } from "react";

import { BackgroundRefresh } from "@/features/orders/background-refresh";
import { CustomerListView } from "@/features/customer-profiles/customer-list";
import { loadCustomers, SORT_KEYS, STAGES, type SortKey } from "@/features/customer-profiles/customers";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { database } from "@/lib/db";
import { CUSTOMER_PROFILES_MODULE } from "@/lib/portal/config";
import { requireModule } from "@/lib/portal/staff";
import { searchParamsKey } from "@/lib/search-params-key";
import Loading from "./loading";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

// Nothing here waits on the Portal or the database, so the skeleton reaches the browser at once. Keyed so a
// new search, sort, stage or page shows it at once too, instead of holding the old list until the data lands.
export default async function CustomerProfilesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const raw = await searchParams;

  return (
    <>
      <BackgroundRefresh topics={["customers"]} />
      <Suspense key={searchParamsKey(raw)} fallback={<Loading />}>
        <CustomerProfilesData raw={raw} />
      </Suspense>
    </>
  );
}

async function CustomerProfilesData({ raw }: { raw: Awaited<SearchParams> }) {
  await requireModule(CUSTOMER_PROFILES_MODULE);

  const sort = SORT_KEYS.includes(first(raw.sort) as SortKey)
    ? (first(raw.sort) as SortKey)
    : "customerSince";
  const direction = first(raw.dir) === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number.parseInt(first(raw.page), 10) || 1);
  const search = first(raw.q).trim();

  const stage = STAGES.find((s) => s === first(raw.stage));

  const result = await loadCustomers(database, { search, stage, sort, direction, page });

  if (!result.ok) {
    return (
      <div className="p-md sm:p-lg space-y-md">
        <h1 className="text-2xl font-semibold leading-[normal] text-foreground">Customers</h1>
        <Alert variant="destructive">
          <AlertTitle>Customers are temporarily unavailable</AlertTitle>
          <AlertDescription>
            CREOMS could not read the store&apos;s customer data. Reload to try again; if it keeps
            happening, tell whoever maintains CREOMS.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const { list } = result;

  return (
    <div className="space-y-5 px-xl py-7">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold leading-[normal] text-foreground">Customers</h1>
        <p className="text-sm text-muted-foreground">
          {list.profileCount} customers · one profile per person, matched by email or phone at checkout
        </p>
      </div>
      <CustomerListView list={list} params={{ search, stage, sort, direction, page: list.page }} />
    </div>
  );
}
