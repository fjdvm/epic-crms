// @vitest-environment jsdom
import { someServiceLevel } from "./service-level-fixture";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Conversations } from "@/features/tickets/conversations";
import { ConversationsView } from "@/features/tickets/conversations-view";
import { takeOver } from "@/features/tickets/escalate-actions";
import { assignTicket, reassignOptions } from "@/features/tickets/reassign-actions";
import type { TicketDetail } from "@/features/tickets/ticket";

vi.mock("@/features/tickets/actions", () => ({
  claim: vi.fn(),
  release: vi.fn(),
  reply: vi.fn(),
  resolve: vi.fn(),
  liveUrl: vi.fn(async () => null),
}));
vi.mock("@/features/tickets/escalate-actions", () => ({ escalate: vi.fn(), takeEscalated: vi.fn(), sendBack: vi.fn(), takeOver: vi.fn() }));
vi.mock("@/features/tickets/reassign-actions", () => ({ assignTicket: vi.fn(), reassignAll: vi.fn(), reassignOptions: vi.fn(), absentTickets: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

const NOW = new Date("2026-10-20T12:00:00Z");

const ticket = (overrides: Partial<TicketDetail> = {}): TicketDetail => ({
  id: 208,
  subject: "Halaya pouch arrived leaking",
  status: "open",
  category: "Order Issue",
  priority: "high",
  openedAt: new Date("2026-10-19T02:00:00Z"),
  claimerName: "Bernice",
  claimerId: "bernice",
  hold: null,
  serviceLevel: someServiceLevel(),
  rating: null,
  followUpOf: null,
  followUps: [],
  messages: [
    {
      id: 1,
      sender: "customer",
      senderName: "Maria",
      body: "One of the halaya pouches was leaking.",
      hasAttachment: false,
      createdAt: new Date("2026-10-19T02:12:00Z"),
    },
  ],
  order: { id: 1042, total: 100_700, status: "dispatched", lines: [{ product: "Smooth tub", quantity: 2 }] },
  customer: { id: "c1", name: "Maria Santos", stage: "repeat", orders: 6, totalSpent: 473_400 },
  ...overrides,
});

function view(selected: TicketDetail | null = ticket(), viewerId = "bernice", escalatedIds: number[] = [], manager = false) {
  const conversations: Conversations = {
    chats: [
      { ticketId: 208, customerName: "Maria Santos", customerEmail: "", orderId: null, claimedById: viewerId, active: true, preview: "Replacement please", lastActivity: new Date(NOW.getTime() - 5 * 60_000) },
      { ticketId: 206, customerName: "Ana Reyes", customerEmail: "", orderId: null, claimedById: viewerId, active: true, preview: "My receipt was rejected", lastActivity: new Date(NOW.getTime() - 3 * 3_600_000) },
    ],
    selected,
  };

  return render(<ConversationsView conversations={conversations} viewerId={viewerId} viewerName="Bernice" now={NOW} escalatedIds={escalatedIds} manager={manager} />);
}

const openMore = () => fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });

describe("the Conversations page as designed", () => {
  it("lists each chat with Customer name, preview, time and Ticket number, linking to it", () => {
    view();

    const list = screen.getByRole("navigation", { name: "Chats" });
    const ana = within(list).getByRole("link", { name: /Ana Reyes/ });

    expect(ana.textContent).toBe("Ana Reyes TKT-2063hMy receipt was rejected");
    expect(ana.getAttribute("href")).toBe("/conversations?ticket=206");
    expect(within(list).getByRole("link", { name: /Maria Santos/ }).textContent).toContain("5m");
    expect(within(list).getByRole("link", { name: /Maria Santos/ }).getAttribute("aria-current")).toBe("true");
  });

  it("drops the Compose button, Not matched label and Turn this into card", () => {
    view();

    for (const gone of ["Compose", "Not matched", "Turn this into…", "Convert to ticket", "Messenger"]) {
      expect(screen.queryByText(gone)).toBeNull();
    }
  });

  it("shows the open chat's Messages and a reply box", () => {
    view();

    const chat = screen.getByRole("region", { name: "Chat" });

    expect(within(chat).getByText("One of the halaya pouches was leaking.")).toBeTruthy();
    expect(within(chat).getByRole("textbox", { name: "Write a reply" })).toBeTruthy();
  });

  it("shows the chat header with name, Ticket number, who claimed it, the order and a link to the Ticket", () => {
    view();

    const chat = screen.getByRole("region", { name: "Chat" });

    expect(within(chat).getByRole("heading", { name: "Maria Santos · TKT-208" })).toBeTruthy();
    expect(within(chat).getByText("Claimed by you · BR-1042")).toBeTruthy();
    expect(within(chat).getByRole("link", { name: "Open ticket" }).getAttribute("href")).toBe("/tickets/208");
  });

  it("says Unclaimed in the header without a Claimer, and offers Claim", () => {
    view(ticket({ order: null, claimerId: null, claimerName: null }), "carlo");
    const chat = screen.getByRole("region", { name: "Chat" });

    expect(within(chat).getByText("Unclaimed")).toBeTruthy();
    expect(within(chat).getByRole("button", { name: "Claim" })).toBeTruthy();
  });

  it("offers Mine, Unclaimed and All tabs that keep the open chat's search", () => {
    window.history.replaceState(null, "", "/conversations?tab=unclaimed&q=maria");
    render(
      <ConversationsView
        conversations={{ chats: [], selected: null }}
        viewerId="bernice"
        viewerName="Bernice"
        query="maria"
        scopes={["mine", "unclaimed", "all"]}
      />,
    );
    const tabs = screen.getByRole("navigation", { name: "Inbox" });

    expect(within(tabs).getByRole("link", { name: "Unclaimed" }).getAttribute("aria-current")).toBe("page");
    expect(within(tabs).getByRole("link", { name: "All" }).getAttribute("href")).toBe("/conversations?tab=all&q=maria");
    expect(within(tabs).getByRole("link", { name: "Mine" }).getAttribute("href")).toBe("/conversations?q=maria");
  });

  it("opens Internal note from the vertical ⋯ menu, with no tabs, and goes back to the reply", async () => {
    view();

    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add internal note" })).toBeNull();
    openMore();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Internal note" }));

    expect(screen.getByPlaceholderText("Write a note for your teammates…")).toBeTruthy();
    expect(screen.queryByText(/Only the claimer can reply/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to reply" }));
    expect(screen.queryByPlaceholderText("Write a note for your teammates…")).toBeNull();
    expect(screen.getByText(/Only the claimer can reply/)).toBeTruthy();
  });

  it("keeps Release and Escalate inside More actions", async () => {
    view();

    expect(screen.queryByRole("button", { name: "Release" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Escalate" })).toBeNull();
    openMore();

    expect(await screen.findByRole("menuitem", { name: "Release" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "Escalate" }));
    expect(await screen.findByRole("dialog", { name: "Escalate TKT-208?" })).toBeTruthy();
  });

  it("offers no Escalate once the Ticket is escalated, and only Internal note to a non-claimer", () => {
    const escalated = view(ticket(), "bernice", [208]);
    openMore();
    expect(screen.getByRole("menuitem", { name: "Release" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Escalate" })).toBeNull();
    escalated.unmount();

    view(ticket(), "carlo");
    openMore();
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Internal note"]);
  });

  it("lets a Manager escalate a chat someone else holds from More actions, but not Release it", async () => {
    view(ticket(), "mark", [], true);
    openMore();

    expect(screen.queryByRole("menuitem", { name: "Release" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Escalate" }));
    const dialog = await screen.findByRole("dialog", { name: "Escalate TKT-208?" });
    expect(within(dialog).getByText(/the Claimer are alerted/)).toBeTruthy();
  });

  it("lets a Manager claim a chat someone else holds, after a confirm, and reply at once", () => {
    vi.mocked(takeOver).mockReturnValue(new Promise(() => {}));
    view(ticket(), "mark", [], true);
    expect(screen.queryByRole("textbox", { name: "Write a reply" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Claim" }));
    expect(takeOver).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("alertdialog", { name: "Claim TKT-208 from Bernice?" })).getByRole("button", { name: "Claim" }));

    expect(takeOver).toHaveBeenCalledWith(208, "bernice", expect.any(String));
    expect(screen.getByText(/Claimed by you/)).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Write a reply" })).toBeTruthy();
  });

  it("offers Staff neither Claim, Escalate nor Reassign on a chat someone else holds, and no Reassign on their own", () => {
    const other = view(ticket(), "carlo");

    expect(screen.queryByRole("button", { name: "Claim" })).toBeNull();
    openMore();
    expect(screen.queryByRole("menuitem", { name: "Escalate" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Reassign" })).toBeNull();
    other.unmount();

    view();
    openMore();
    expect(screen.queryByRole("menuitem", { name: "Reassign" })).toBeNull();
  });

  it("lets a Manager reassign a chat, their own included, down to a Staff member from More actions", async () => {
    vi.mocked(reassignOptions).mockResolvedValue({ ok: true, teammates: [
      { id: "rhea", name: "Rhea", role: "staff", open: 3 },
      { id: "noel", name: "Noel", role: "manager", open: 1 },
    ] });
    vi.mocked(assignTicket).mockReturnValue(new Promise(() => {}));
    view(ticket({ claimerId: "mark", claimerName: "Mark" }), "mark", [], true);
    expect(screen.getByRole("textbox", { name: "Write a reply" })).toBeTruthy();

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "Reassign" }));
    const dialog = await screen.findByRole("dialog", { name: "Reassign TKT-208" });
    fireEvent.click(await within(dialog).findByLabelText(/Rhea/));
    expect(within(dialog).queryByLabelText(/Noel/)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), { target: { value: "Rhea knows this order" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reassign to Rhea" }));

    expect(assignTicket).toHaveBeenCalledWith(208, "mark", "rhea", "Rhea knows this order", expect.any(String), null);
    expect(screen.getByText(/Claimed by Rhea/)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Write a reply" })).toBeNull();
  });

  it("offers a Manager Reassign on someone else's chat too", () => {
    view(ticket(), "mark", [], true);
    openMore();

    expect(screen.getByRole("menuitem", { name: "Reassign" })).toBeTruthy();
  });

  it("opens an image full screen, steps through the chat's images and closes it", () => {
    const image = (id: number, url: string) => ({
      id,
      sender: "customer" as const,
      senderName: "Maria",
      body: id === 1 ? "Here are photos" : "",
      hasAttachment: true,
      attachmentUrl: url,
      attachmentType: "image/jpeg",
      attachmentName: `IMG_${id}.jpg`,
      attachmentSize: 1_200_000,
      createdAt: new Date("2026-10-19T02:12:00Z"),
    });
    view(ticket({ messages: [image(1, "https://f/1.jpg"), image(2, "https://f/2.jpg")] }));

    fireEvent.click(screen.getAllByRole("button", { name: "Open image from Maria" })[1]);
    const viewer = screen.getByRole("dialog", { name: "Photo from Maria" });

    expect(within(viewer).getByText("2 of 2 in chat")).toBeTruthy();
    expect(within(viewer).getByText(/IMG_2\.jpg · 1\.2 MB/)).toBeTruthy();
    expect(within(viewer).getByText("100%")).toBeTruthy();
    fireEvent.click(within(viewer).getByRole("button", { name: "Zoom in" }));
    expect(within(viewer).getByText("150%")).toBeTruthy();
    fireEvent.click(within(viewer).getByRole("button", { name: "Previous image" }));
    expect(within(viewer).getByText("1 of 2 in chat")).toBeTruthy();
    expect(within(viewer).getByText("Here are photos")).toBeTruthy();
    fireEvent.click(within(viewer).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("gives another Staff member no reply box on a Claimed Ticket", () => {
    view(ticket(), "carlo");

    expect(screen.queryByRole("textbox", { name: "Write a reply" })).toBeNull();
    expect(screen.getByText("Bernice claimed this Ticket, so only they can reply.")).toBeTruthy();
  });

  it("says so when there are no chats", () => {
    render(<ConversationsView conversations={{ chats: [], selected: null }} viewerId="bernice" viewerName="Bernice" />);

    expect(screen.getByText("No chats yet.")).toBeTruthy();
  });
});

describe("the read-only chat for Admin", () => {
  it("shows the Messages but no reply box, notes, claim buttons or draft panel", () => {
    render(
      <ConversationsView
        conversations={{ chats: [], selected: ticket() }}
        viewerId="admin"
        viewerName="Admin"
        readOnly
      />,
    );
    const chat = screen.getByRole("region", { name: "Chat" });

    expect(within(chat).getByText("One of the halaya pouches was leaking.")).toBeTruthy();
    expect(within(chat).getByText(/Read-only · Admin can read chats but never reply or run AI/)).toBeTruthy();
    expect(within(chat).getByRole("link", { name: "Open ticket" })).toBeTruthy();
    expect(within(chat).queryByRole("textbox")).toBeNull();
    expect(within(chat).queryByRole("tab", { name: "Internal note" })).toBeNull();
    expect(within(chat).queryByRole("button", { name: "Claim" })).toBeNull();
    expect(within(chat).queryByRole("button", { name: "More actions" })).toBeNull();
  });
});

describe("the draft panel on the chat", () => {
  it("offers no AI suggestion in Conversations (owner's request, 2026-12-12)", () => {
    view(ticket(), "bernice");
    expect(screen.queryByRole("region", { name: "Draft reply" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "AI suggestion" })).toBeNull();
    expect(screen.queryByText("AI suggestion")).toBeNull();
  });
});
