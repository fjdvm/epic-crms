"use client";

import { useRouter, useSearchParams } from "next/navigation";

import { FilterMenu } from "@/components/shared/table-controls/filter-menu";
import { ClearFilters, ListToolbar, UrlSearchInput } from "@/components/shared/table-controls/table-toolbar";

import { PRIORITY_LABELS } from "./pill";
import {
  hasTicketFilters,
  parseTicketParams,
  ticketsHref,
  type TicketParams,
} from "./ticket-params";
import {
  TICKET_PRIORITIES,
  UNCLAIMED,
  type TicketFilterOptions,
  type TicketPriority,
} from "./tickets";

function useTicketParams(): TicketParams {
  const search = useSearchParams();

  return parseTicketParams(Object.fromEntries(search.entries()));
}

/**
 * The search box. It stays mounted while the list under it reloads, so typing is never interrupted; the
 * address follows what is typed, and the list shows its skeleton until the matches arrive. The open chat
 * may not match the new search, so it closes and the first match opens instead.
 */
export function ChatSearchInput({ label, placeholder, shallow = false }: { label: string; placeholder: string; shallow?: boolean }) {
  // The Conversations inbox filters in the browser: the address follows the search and the open chat stays.
  return shallow
    ? <UrlSearchInput label={label} placeholder={placeholder} shallow />
    : <UrlSearchInput label={label} placeholder={placeholder} clear={["ticket"]} />;
}

/** Search, the filters and Clear filters over the Tickets list. Each change goes to the first page. */
export function TicketToolbar({ options }: { options: TicketFilterOptions }) {
  const router = useRouter();
  const params = useTicketParams();

  const go = (change: Partial<TicketParams>) =>
    router.replace(ticketsHref({ ...params, ...change, page: 1 }));
  return (
    <ListToolbar
      label="Search and filter Tickets"
      search={
        <ChatSearchInput
          label="Search Tickets"
          placeholder="Ticket no., customer, email or order"
        />
      }
    >
      <FilterMenu
        clear={false}
        groups={[
          {
            key: "priority",
            label: "Priority",
            options: TICKET_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p] })),
            selected: params.priority ? [params.priority] : [],
          },
          {
            key: "category",
            label: "Category",
            options: options.categories.map((c) => ({ value: c, label: c })),
            selected: params.category ? [params.category] : [],
          },
          {
            key: "claimedBy",
            label: "Claimed by",
            options: [
              { value: UNCLAIMED, label: "Unclaimed" },
              ...options.claimers.map((c) => ({ value: c.id, label: c.name })),
            ],
            selected: params.claimedBy ? [params.claimedBy] : [],
          },
          { key: "overdue", label: "Overdue", options: [{ value: "yes", label: "Overdue only" }], selected: params.overdue ? ["yes"] : [] },
          { key: "escalated", label: "Escalated", options: [{ value: "yes", label: "Escalated only" }], selected: params.escalated ? ["yes"] : [] },
        ]}
        onChange={(key, values) => {
          const value = values[0];
          if (key === "priority") go({ priority: value as TicketPriority | undefined });
          else if (key === "category") go({ category: value });
          else if (key === "overdue") go({ overdue: value ? true : undefined });
          else if (key === "escalated") go({ escalated: value ? true : undefined });
          else go({ claimedBy: value });
        }}
        onClear={() => go({ priority: undefined, category: undefined, claimedBy: undefined, overdue: undefined, escalated: undefined })}
      />

      {hasTicketFilters(params) && (
        <ClearFilters onClear={() => router.replace(ticketsHref({ tab: params.tab, page: 1 }))} />
      )}
    </ListToolbar>
  );
}
