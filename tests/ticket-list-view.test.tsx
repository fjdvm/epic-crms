// @vitest-environment jsdom
import { someServiceLevel } from "./service-level-fixture";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { assignTicket, reassignOptions, suggestTicketAssignee } from "@/features/tickets/reassign-actions";
import { takeOver } from "@/features/tickets/escalate-actions";
import { resetAssignSuggestions } from "@/features/tickets/assign-suggestion";
import { TicketListView } from "@/features/tickets/ticket-list";
import type { TicketList, TicketRow } from "@/features/tickets/tickets";


vi.mock("@/features/tickets/reassign-actions", () => ({ assignTicket: vi.fn(), suggestTicketAssignee: vi.fn(), reassignOptions: vi.fn(), reassignAll: vi.fn(), absentTickets: vi.fn() }));
vi.mock("@/features/tickets/actions", () => ({ claim: vi.fn(), release: vi.fn(), reply: vi.fn(), resolve: vi.fn(), addNote: vi.fn(), listTicketNotes: vi.fn().mockResolvedValue({ ok: true, notes: [{ id: 1, authorName: "Bea", body: "Called the courier", at: "2026-10-20T01:00:00Z" }] }) }));
vi.mock("@/features/tickets/escalate-actions", () => ({ escalate: vi.fn(), sendBack: vi.fn(), takeEscalated: vi.fn(), takeOver: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

afterEach(() => {
  cleanup();
  resetAssignSuggestions();
  vi.mocked(suggestTicketAssignee).mockReset();
});

const row = (overrides: Partial<TicketRow>): TicketRow => ({
  id: 208,
  subject: "Halaya pouch arrived leaking",
  customerName: "Maria Santos",
  category: "Damaged item",
  claimedById: null,
  claimedByName: null,
  orderId: 1042,
  priority: "high",
  status: "open",
  waiting: false,
  overdue: false,
  escalated: false,
  createdAt: new Date("2026-10-19T00:00:00Z"),
  lastActivity: new Date("2026-10-20T00:00:00Z"),
  serviceLevel: someServiceLevel(),
  ...overrides,
});

function view(rows: TicketRow[]) {
  const list: TicketList = {
    rows,
    counts: { open: 7, waiting: 3, on_hold: 2, resolved: 9, completed: 119, all: 135, mine: 4, staffs: 0 },
    totalOpen: 7,
    overdue: 2,
    page: 1,
    pageSize: 25,
    totalPages: 1,
  };

  return render(<TicketListView list={list} params={{ tab: "open", page: 1 }} viewer={{ id: "me", name: "Me", role: "staff" }} />);
}

describe("the Tickets list order", () => {
  it("opens by Priority: Urgent first, Low last", () => {
    view([
      row({ id: 1, subject: "Low one", priority: "low" }),
      row({ id: 2, subject: "Urgent one", priority: "urgent" }),
      row({ id: 3, subject: "Normal one", priority: "normal" }),
    ]);
    expect(screen.getByRole("button", { name: "Sort: Priority" })).toBeTruthy();
    const subjects = screen.getAllByText(/^\(#\d\) (Low|Urgent|Normal) one$/).map((e) => e.textContent?.replace(/^\(#\d\) /, ""));
    expect(subjects).toEqual(["Urgent one", "Normal one", "Low one"]);
  });
});

describe("the Tickets list as designed", () => {
  it("opens a Ticket in a drawer, with Claim only on an Unclaimed one", () => {
    view([row({ id: 208 }), row({ id: 207, claimedById: "staff-2", claimedByName: "Rhea" })]);

    expect(screen.getByText("Rhea")).toBeTruthy();
    expect(screen.getByText("Assign")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Open TKT-208" }));

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Claim" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open conversation" }).getAttribute("href")).toBe("/conversations?ticket=208&tab=unclaimed");
  });

  it("badges only the Tickets a Manager has been asked about", () => {
    view([row({ id: 208, escalated: true }), row({ id: 207 })]);

    expect(screen.getAllByText("Escalated")).toHaveLength(1);
  });

  it("shows each Ticket's Category on its details line", () => {
    view([row({ category: "Damaged item" })]);

    expect(screen.getByText(/Damaged item/)).toBeTruthy();
  });

  it("says nothing matched when a search or filter leaves no Tickets", () => {
    const list: TicketList = {
      rows: [],
      counts: { open: 0, waiting: 0, on_hold: 0, resolved: 0, completed: 0, all: 0, mine: 0, staffs: 0 },
      totalOpen: 7,
      overdue: 2,
      page: 1,
      pageSize: 25,
      totalPages: 1,
    };

    render(<TicketListView list={list} params={{ tab: "open", page: 1, q: "nobody" }} />);

    expect(screen.getByText("No Tickets match this search and these filters.")).toBeTruthy();
  });

  it("keeps the search and filters when moving between tabs", () => {
    const list = { rows: [row({})], counts: { open: 1, waiting: 0, on_hold: 0, resolved: 0, completed: 0, all: 1, mine: 0, staffs: 0 }, totalOpen: 1, overdue: 0, page: 1, pageSize: 25, totalPages: 1 };

    render(<TicketListView list={list} params={{ tab: "open", page: 1, q: "maria", priority: "high", overdue: true }} />);

    expect(screen.getByRole("link", { name: "Mine 0" }).getAttribute("href")).toBe(
      "/tickets?tab=mine&q=maria&priority=high&overdue=1",
    );
  });

  it("has the six tabs with their counts and no Channel column", () => {
    view([row({})]);

    expect(screen.getByRole("link", { name: "Open 7" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Waiting on customer 3" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Resolved 9" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Completed 119" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "All 135" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Mine 4" })).toBeTruthy();
    expect(screen.queryByText("Channel")).toBeNull();
    for (const header of ["Details", "Service level", "Assigned", "Priority", "Activity status", "Status"]) {
      // "Priority" is also the Sort dropdown's value; the heading is the one outside it.
      expect(screen.getAllByText(header).filter((e) => !e.closest("[aria-haspopup]"))).toHaveLength(1);
    }
  });

  it("shows the Ticket number, None yet, and a pill for each status", () => {
    view([
      row({ id: 208 }),
      row({ id: 205, orderId: null, priority: "normal", waiting: true }),
      row({ id: 203, priority: "normal", status: "resolved" }),
      row({ id: 202, priority: "normal", status: "completed" }),
      row({ id: 201, overdue: true }),
    ]);

    expect(screen.getByText("(#208) Halaya pouch arrived leaking")).toBeTruthy();
    expect(screen.getAllByText(/No order/)).toHaveLength(1);
    expect(screen.getByText("Waiting")).toBeTruthy();
    // The tab strip also says Resolved and Completed; the pills are the ones outside it.
    const pill = (text: string) => screen.getAllByText(text).filter((el) => !el.closest('[role="tab"], nav'));
    expect(pill("Resolved")).toHaveLength(1);
    expect(pill("Completed")).toHaveLength(1);
    expect(screen.getByText("Overdue")).toBeTruthy();
  });

  it("hides the Staffs tab from Staff and shows the people to a Manager", () => {
    const list = { rows: [], counts: { open: 0, waiting: 0, on_hold: 0, resolved: 0, completed: 0, all: 0, mine: 0, staffs: 2 }, totalOpen: 0, overdue: 0, page: 1, pageSize: 25, totalPages: 1 };
    const staffs = [{ id: "rhea", name: "Rhea", role: "staff" as const, open: 3 }];

    render(<TicketListView list={list} params={{ tab: "staffs", page: 1 }} viewer={{ id: "s", name: "S", role: "staff" }} staffs={staffs} />);
    expect(screen.queryByRole("link", { name: "Staffs 2" })).toBeNull();
    cleanup();

    render(<TicketListView list={list} params={{ tab: "staffs", page: 1 }} viewer={{ id: "m", name: "M", role: "manager" }} staffs={staffs} />);
    // The count is the people listed (one), not the Tickets they hold (counts.staffs is 2).
    expect(screen.getByRole("link", { name: "Staffs 1" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Rhea/ }).getAttribute("href")).toBe("/tickets?tab=staffs&claimed=rhea");
  });

  it("offers only Staff in the drawer's Assign picker, never a Manager", async () => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    const staffs = [{ id: "rhea", name: "Rhea", role: "staff" as const, open: 3 }, { id: "noel", name: "Noel", role: "manager" as const, open: 1 }];
    const list = { rows: [row({ id: 207 })], counts: { open: 1, waiting: 0, on_hold: 0, resolved: 0, completed: 0, all: 1, mine: 1, staffs: 0 }, totalOpen: 1, overdue: 0, page: 1, pageSize: 25, totalPages: 1 };

    render(<TicketListView list={list} params={{ tab: "open", page: 1 }} viewer={{ id: "m", name: "M", role: "manager" }} staffs={staffs} />);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-207" }));
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Assign to" }), { key: "Enter" });

    expect(await screen.findByRole("option", { name: /Rhea/ })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Noel/ })).toBeNull();
  });

  it("offers a Manager Reassign (not the Assign picker) on a held Ticket, and tells Staff to request approval", () => {
    const staffs = [{ id: "rhea", name: "Rhea", role: "staff" as const, open: 3 }];
    const held = row({ id: 207, claimedById: "staff-2", claimedByName: "Bea" });
    const list = { rows: [held], counts: { open: 0, waiting: 0, on_hold: 0, resolved: 0, completed: 0, all: 0, mine: 0, staffs: 1 }, totalOpen: 1, overdue: 0, page: 1, pageSize: 25, totalPages: 1 };

    render(<TicketListView list={list} params={{ tab: "all", page: 1 }} viewer={{ id: "m", name: "M", role: "manager" }} staffs={staffs} />);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-207" }));
    expect(within(screen.getByRole("region", { name: "Assignment" })).getByRole("button", { name: "Reassign" })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Assign to" })).toBeNull();
    cleanup();

    render(<TicketListView list={list} params={{ tab: "all", page: 1 }} viewer={{ id: "s", name: "S", role: "staff" }} staffs={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-207" }));
    expect(screen.queryByRole("combobox", { name: "Assign to" })).toBeNull();
    expect(screen.getByText(/Request approval/)).toBeTruthy();
    // Someone else's Ticket is not Staff's to read.
    expect(screen.queryByRole("link", { name: "Open conversation" })).toBeNull();
  });

  it("lets a Manager claim or escalate someone else's Ticket from the drawer, and Staff neither", async () => {
    vi.mocked(takeOver).mockReturnValue(new Promise(() => {}));
    const held = row({ id: 207, claimedById: "staff-2", claimedByName: "Bea" });
    const list = { rows: [held], counts: { open: 0, waiting: 0, on_hold: 0, resolved: 0, completed: 0, all: 0, mine: 0, staffs: 1 }, totalOpen: 1, overdue: 0, page: 1, pageSize: 25, totalPages: 1 };

    render(<TicketListView list={list} params={{ tab: "all", page: 1 }} viewer={{ id: "s", name: "S", role: "staff" }} staffs={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-207" }));
    expect(screen.queryByRole("button", { name: "Claim" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Escalate" })).toBeNull();
    cleanup();

    render(<TicketListView list={list} params={{ tab: "all", page: 1 }} viewer={{ id: "ada", name: "Ada", role: "manager" }} staffs={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-207" }));
    const card = screen.getByRole("region", { name: "Assignment" });
    expect(within(card).getByRole("button", { name: "Escalate" })).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Claim" }));
    expect(takeOver).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Claim" }));

    expect(takeOver).toHaveBeenCalledWith(207, "staff-2", expect.any(String));
    expect(within(card).getByText("Ada")).toBeTruthy();
  });

  it("lets a Manager reassign their own Ticket down to a Staff member from the drawer, with a reason", async () => {
    vi.mocked(reassignOptions).mockResolvedValue({ ok: true, teammates: [{ id: "rhea", name: "Rhea", role: "staff", open: 3 }, { id: "noel", name: "Noel", role: "manager", open: 1 }] });
    vi.mocked(assignTicket).mockReturnValue(new Promise(() => {}));
    const list = { rows: [row({ id: 207, claimedById: "m", claimedByName: "M" })], counts: { open: 1, waiting: 0, on_hold: 0, resolved: 0, completed: 0, all: 1, mine: 1, staffs: 0 }, totalOpen: 1, overdue: 0, page: 1, pageSize: 25, totalPages: 1 };

    render(<TicketListView list={list} params={{ tab: "mine", page: 1 }} viewer={{ id: "m", name: "M", role: "manager" }} staffs={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-207" }));
    fireEvent.click(within(screen.getByRole("region", { name: "Assignment" })).getByRole("button", { name: "Reassign" }));
    const dialog = await screen.findByRole("dialog", { name: "Reassign TKT-207" });
    fireEvent.click(await within(dialog).findByLabelText(/Rhea/));
    expect(within(dialog).queryByLabelText(/Noel/)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), { target: { value: "Rhea knows this Customer" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reassign to Rhea" }));

    expect(assignTicket).toHaveBeenCalledWith(207, "m", "rhea", "Rhea knows this Customer", expect.any(String), null);
    expect(within(screen.getByRole("region", { name: "Assignment" })).getByText("Rhea")).toBeTruthy();
  });

  it("offers a Manager Take ticket and Send back on an escalated Ticket, and no second Escalate or Claim", () => {
    const list = { rows: [row({ id: 207, claimedById: "staff-2", claimedByName: "Bea", escalated: true })], counts: { open: 1, waiting: 0, on_hold: 0, resolved: 0, completed: 0, all: 1, mine: 0, staffs: 0 }, totalOpen: 1, overdue: 0, page: 1, pageSize: 25, totalPages: 1 };

    render(<TicketListView list={list} params={{ tab: "all", page: 1 }} viewer={{ id: "m", name: "M", role: "manager" }} staffs={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-207" }));
    const card = screen.getByRole("region", { name: "Assignment" });

    expect(within(card).getByRole("button", { name: "Take ticket" })).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Send back" })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Escalate" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Claim" })).toBeNull();
    cleanup();

    render(<TicketListView list={list} params={{ tab: "all", page: 1 }} viewer={{ id: "s", name: "S", role: "staff" }} staffs={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-207" }));
    expect(screen.queryByRole("button", { name: "Take ticket" })).toBeNull();
  });

  it("confirms before assigning from the drawer, and rolls back with the reason when refused", async () => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    vi.mocked(assignTicket).mockResolvedValue({ ok: false, reason: "claimer-changed" });
    const staffs = [{ id: "rhea", name: "Rhea", role: "staff" as const, open: 3 }];
    const list = { rows: [row({ id: 207 })], counts: { open: 1, waiting: 0, on_hold: 0, resolved: 0, completed: 0, all: 1, mine: 0, staffs: 0 }, totalOpen: 1, overdue: 0, page: 1, pageSize: 25, totalPages: 1 };

    render(<TicketListView list={list} params={{ tab: "open", page: 1 }} viewer={{ id: "m", name: "M", role: "manager" }} staffs={staffs} />);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-207" }));
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Assign to" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: /Rhea/ }));
    expect(assignTicket).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(assignTicket).toHaveBeenCalledWith(207, null, "rhea", "", expect.any(String), null);
    await screen.findByText("Unassigned");
  });

  it("opens an unclaimed Ticket's Conversation from the Unclaimed inbox", () => {
    view([row({ id: 208 })]);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-208" }));

    expect(screen.getByRole("link", { name: "Open conversation" }).getAttribute("href")).toBe("/conversations?ticket=208&tab=unclaimed");
  });

  it("has no checkbox, and shows when each Ticket was created", () => {
    view([row({ id: 208 })]);

    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText(/Created .* · Modified/)).toBeTruthy();
  });

  it("shows Notes and Escalate in the drawer for the Claimer", async () => {
    view([row({ id: 207, claimedById: "me", claimedByName: "Me" })]);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-207" }));

    expect(screen.getByRole("button", { name: "Escalate" })).toBeTruthy();
    expect(await screen.findByText("Called the courier")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add internal note" })).toBeTruthy();
  });
  it("suggests who suits the Ticket as soon as a Manager opens it, and assigns only with their own confirm", async () => {
    vi.mocked(assignTicket).mockResolvedValue({ ok: true, moved: [207], skipped: [] });
    vi.mocked(suggestTicketAssignee).mockResolvedValue({
      ok: true,
      suggestion: {
        id: 9, ticketId: 207, model: "m1", byRule: false, suggestedId: "rhea", suggestedName: "Rhea Lim", suggestedRole: "staff", suggestedOpen: 1,
        why: "They have the lightest load and know Delivery Issue Tickets.", facts: ["1 open Ticket now (team average 2)", "Closed 3 Delivery Issue Tickets before"],
        decision: null, createdAt: "2026-12-09T00:00:00Z",
      },
    });
    const staffs = [{ id: "rhea", name: "Rhea Lim", role: "staff" as const, open: 1 }, { id: "liza", name: "Liza", role: "staff" as const, open: 4 }];
    const list = { rows: [row({ id: 207 })], counts: { open: 1, waiting: 0, on_hold: 0, resolved: 0, completed: 0, all: 1, mine: 0, staffs: 0 }, totalOpen: 1, overdue: 0, page: 1, pageSize: 25, totalPages: 1 };

    render(<TicketListView list={list} params={{ tab: "open", page: 1 }} viewer={{ id: "m", name: "M", role: "manager" }} staffs={staffs} />);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-207" }));

    expect(screen.getByText("Finding the best person…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Suggest assignee" })).toBeNull();
    expect(await screen.findByText("Why Rhea suits this Ticket")).toBeTruthy();
    expect(suggestTicketAssignee).toHaveBeenCalledTimes(1);
    expect(screen.getByText("They have the lightest load and know Delivery Issue Tickets.")).toBeTruthy();
    expect(screen.getByText("Closed 3 Delivery Issue Tickets before")).toBeTruthy();
    expect(assignTicket).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Assign Rhea" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(assignTicket).toHaveBeenCalledWith(207, null, "rhea", "AI-suggested: They have the lightest load and know Delivery Issue Tickets.", expect.any(String), 9);
  });

  it("does not ask the model again when the Manager cancels the confirm", async () => {
    vi.mocked(suggestTicketAssignee).mockResolvedValue({
      ok: true,
      suggestion: {
        id: 10, ticketId: 209, model: "m1", byRule: true, suggestedId: "rhea", suggestedName: "Rhea Lim", suggestedRole: "staff", suggestedOpen: 1,
        why: "Lightest load.", facts: [], decision: null, createdAt: "2026-12-09T00:00:00Z",
      },
    });
    const staffs = [{ id: "rhea", name: "Rhea Lim", role: "staff" as const, open: 1 }];
    const list = { rows: [row({ id: 209 })], counts: { open: 1, waiting: 0, on_hold: 0, resolved: 0, completed: 0, all: 1, mine: 0, staffs: 0 }, totalOpen: 1, overdue: 0, page: 1, pageSize: 25, totalPages: 1 };

    render(<TicketListView list={list} params={{ tab: "open", page: 1 }} viewer={{ id: "m", name: "M", role: "manager" }} staffs={staffs} />);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-209" }));
    fireEvent.click(await screen.findByRole("button", { name: "Assign Rhea" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(await screen.findByRole("button", { name: "Assign Rhea" })).toBeTruthy();
    expect(suggestTicketAssignee).toHaveBeenCalledTimes(1);
  });

  it("says why when no suggestion comes, and lets the Manager try again", async () => {
    vi.mocked(suggestTicketAssignee).mockResolvedValue({ ok: false, reason: "unavailable" });
    const staffs = [{ id: "rhea", name: "Rhea Lim", role: "staff" as const, open: 1 }];
    const list = { rows: [row({ id: 210 })], counts: { open: 1, waiting: 0, on_hold: 0, resolved: 0, completed: 0, all: 1, mine: 0, staffs: 0 }, totalOpen: 1, overdue: 0, page: 1, pageSize: 25, totalPages: 1 };

    render(<TicketListView list={list} params={{ tab: "open", page: 1 }} viewer={{ id: "m", name: "M", role: "manager" }} staffs={staffs} />);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-210" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(suggestTicketAssignee).toHaveBeenCalledTimes(2));
  });

  it("does not ask for an assignee suggestion for Staff", () => {
    view([row({ id: 208 })]);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-208" }));

    expect(screen.queryByText("Finding the best person…")).toBeNull();
    expect(suggestTicketAssignee).not.toHaveBeenCalled();
  });

  it("has no Close button in the drawer, only the two ways out", () => {
    view([row({ id: 208 })]);
    fireEvent.click(screen.getByRole("button", { name: "Open TKT-208" }));

    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    expect(screen.getByRole("link", { name: "Open full page" }).getAttribute("href")).toBe("/tickets/208");
    expect(screen.getByRole("region", { name: "Assignment" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Internal notes" })).toBeTruthy();
  });
});
