import { StatusTabs } from "@/components/shared/status-tabs";
import { Sparkles } from "lucide-react";
import { TAB_LABELS } from "@/features/tickets/ticket-list";
import { TICKET_TABS } from "@/features/tickets/tickets";
import { requireModule } from "@/lib/portal/staff";
import { TICKETS_MODULE } from "@/lib/portal/config";
import { ticketsDatabase } from "@/lib/tickets-db";
import {
  handoffs,
  mayReadResults,
  todaysCounts,
} from "@/features/order-assistant/data";
import { HandoffTable } from "@/features/order-assistant/handoff-table";

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-xl border border-[#e6e1ee] bg-white px-[18px] py-4">
      <p className="text-[13px] font-medium text-[#71717a]">{label}</p>
      <p className="text-2xl font-semibold text-[#18181b]">{value}</p>
      <p className="text-xs text-[#71717a]">{note}</p>
    </div>
  );
}

export default async function AssistantTickets() {
  const staff = await requireModule(TICKETS_MODULE);
  const now = new Date();
  const data = await Promise.resolve()
    .then(async () => {
      const db = ticketsDatabase();
      return { rows: await handoffs(db), today: await todaysCounts(db, now) };
    })
    .catch(() => null);
  if (!data)
    return (
      <p role="alert" className="p-8">
        Order assistant Tickets are temporarily unavailable. Reload to try
        again.
      </p>
    );
  const { rows, today } = data;
  const share = today.questions
    ? `${Math.round((rows.length / today.questions) * 100)}% of questions`
    : "No questions today";
  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-4 overflow-hidden px-8 py-7">
      <div className="shrink-0 space-y-1">
        <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">
          Tickets
        </h1>
        <p className="text-sm text-[#6e6680]">
          Every customer conversation starts as a ticket. The order assistant
          answers simple questions and opens a ticket when a person is needed.
        </p>
      </div>
      <div className="flex shrink-0 gap-4">
        <Stat
          label="Answered by assistant today"
          value={String(today.answered)}
          note="No ticket needed"
        />
        <Stat
          label="Handed off to staff"
          value={String(rows.length)}
          note={share}
        />
      </div>
      <StatusTabs
        label="Ticket tabs"
        active="assistant"
        tabs={[
          ...TICKET_TABS.map((tab) => ({ key: tab as string, label: TAB_LABELS[tab], href: `/tickets?tab=${tab}` })),
          { key: "assistant", label: "From order assistant", count: rows.length, href: "/tickets/assistant" },
          ...(mayReadResults(staff.role) ? [{ key: "results", label: "Results", href: "/tickets/assistant/results" }] : []),
        ]}
      />
      <HandoffTable
        now={now}
        rows={rows.map((r) => ({
          ticket_id: r.ticket_id,
          reason: r.reason,
          sent_at: r.sent_at,
          subject: r.subject,
          customer_name: r.customer_name,
          order_id: r.order_id,
          claimed_by_name: r.claimed_by_name,
        }))}
      />
      <div className="flex shrink-0 gap-2.5 rounded-[10px] bg-[#ede4f7] p-3 text-[#5b2a86]">
        <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
        <div>
          <p className="text-[13px] font-semibold">
            How the assistant decides to hand off
          </p>
          <p className="text-xs">
            Assistant answers are based only on live order, payment and delivery
            data. It never promises refunds, discounts or replacements — those
            always come to a person.
          </p>
        </div>
      </div>
    </div>
  );
}
