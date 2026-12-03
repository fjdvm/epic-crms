// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { openChatId, type ConversationRow } from "@/features/tickets/conversations";
import { ChatPane, ConversationsNavigation } from "@/features/tickets/conversations-navigation";
import { ConversationInbox } from "@/features/tickets/conversations-view";

// Never settles, as a chat the server has not answered for yet.
const push = vi.fn((_href: string) => new Promise<void>(() => {}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/features/tickets/actions", () => ({}));

afterEach(() => { cleanup(); push.mockClear(); window.history.replaceState(null, "", "/conversations"); });

const chat = (ticketId: number, customerName: string, claimedById: string | null = "bernice"): ConversationRow => ({
  ticketId, customerName, customerEmail: "", orderId: null, claimedById, active: true,
  preview: "Hello", lastActivity: new Date("2026-10-19T02:12:00Z"),
});
const chats = [chat(208, "Maria Santos"), chat(209, "Ana Cruz")];

function screenWithChats() {
  render(
    <ConversationsNavigation>
      <ConversationInbox chats={chats} viewerId="bernice" selectedId={208} />
      <ChatPane><p>Chat with Maria</p></ChatPane>
    </ConversationsNavigation>,
  );

  return within(screen.getByRole("navigation", { name: "Chats" }));
}

describe("opening a chat", () => {
  it("highlights it and skeletons only the chat, keeping the inbox", async () => {
    const inbox = screenWithChats();

    fireEvent.click(inbox.getByRole("link", { name: /Ana Cruz/ }));

    expect(await screen.findByRole("status", { name: "Loading chat" })).toBeTruthy();
    expect(screen.queryByText("Chat with Maria")).toBeNull();
    expect(inbox.getByRole("link", { name: /Ana Cruz/ }).getAttribute("aria-current")).toBe("true");
    expect(inbox.getByRole("link", { name: /Maria Santos/ }).getAttribute("aria-current")).toBeNull();
    expect(push).toHaveBeenCalledWith("/conversations?ticket=209");
  });

  it("leaves a Ctrl-click to the browser", () => {
    const inbox = screenWithChats();
    const link = inbox.getByRole("link", { name: /Ana Cruz/ });
    const click = createEvent.click(link, { ctrlKey: true });
    // The component must leave it alone; jsdom cannot follow it, so stop it after React has had its turn.
    let preventedByUs = true;
    const stop = (event: Event) => { preventedByUs = event.defaultPrevented; event.preventDefault(); };
    window.addEventListener("click", stop, { once: true });
    fireEvent(link, click);

    expect(preventedByUs).toBe(false);

    expect(push).not.toHaveBeenCalled();
    expect(screen.getByText("Chat with Maria")).toBeTruthy();
  });

  it("does nothing new on the chat already open", () => {
    const inbox = screenWithChats();

    fireEvent.click(inbox.getByRole("link", { name: /Maria Santos/ }));

    expect(push).not.toHaveBeenCalled();
    expect(screen.getByText("Chat with Maria")).toBeTruthy();
  });
});

describe("switching inbox tabs", () => {
  it("stays in the browser: the address changes, nothing is asked of the server", () => {
    const replace = vi.spyOn(window.history, "replaceState");
    render(<ConversationInbox chats={chats} viewerId="bernice" scopes={["mine", "unclaimed", "all"]} />);

    fireEvent.click(within(screen.getByRole("navigation", { name: "Inbox" })).getByRole("link", { name: "All" }));

    expect(replace).toHaveBeenCalledWith(null, "", "/conversations?tab=all");
    expect(push).not.toHaveBeenCalled();
    replace.mockRestore();
  });

  it("shows the tab and search in the address, filtered and newest first, with someone else's chat on All", () => {
    const rows = [
      { ...chat(301, "Maria Santos"), lastActivity: new Date("2026-10-19T01:00:00Z") },
      { ...chat(302, "Ana Cruz", "fitz"), lastActivity: new Date("2026-10-19T03:00:00Z") },
      { ...chat(303, "Mara Lim", null), lastActivity: new Date("2026-10-19T02:00:00Z") },
    ];
    const names = () =>
      within(screen.getByRole("navigation", { name: "Chats" })).queryAllByRole("link").map((l) => l.textContent?.split(" TKT")[0]);

    window.history.replaceState(null, "", "/conversations?tab=all");
    render(<ConversationInbox chats={rows} viewerId="bernice" scopes={["mine", "unclaimed", "all"]} />);
    expect(names()).toEqual(["Ana Cruz", "Mara Lim", "Maria Santos"]);
    cleanup();

    window.history.replaceState(null, "", "/conversations?tab=all&q=mar");
    render(<ConversationInbox chats={rows} viewerId="bernice" scopes={["mine", "unclaimed", "all"]} />);
    expect(names()).toEqual(["Mara Lim", "Maria Santos"]);
    cleanup();

    window.history.replaceState(null, "", "/conversations");
    render(<ConversationInbox chats={rows} viewerId="bernice" scopes={["mine", "unclaimed", "all"]} />);
    expect(names()).toEqual(["Maria Santos"]);
  });

  it("never lets the address open a tab the Role does not have", () => {
    window.history.replaceState(null, "", "/conversations?tab=all");
    render(<ConversationInbox chats={chats} viewerId="bernice" scopes={["mine", "unclaimed"]} />);

    const tabs = screen.getByRole("navigation", { name: "Inbox" });
    expect(within(tabs).queryByRole("link", { name: "All" })).toBeNull();
    expect(within(tabs).getByRole("link", { name: "Mine" }).getAttribute("aria-current")).toBe("page");
  });

  it("fits the three tabs in the column with no scrolling strip", () => {
    render(<ConversationInbox chats={chats} viewerId="bernice" scopes={["mine", "unclaimed", "all"]} />);

    const tabs = screen.getByRole("navigation", { name: "Inbox" });
    expect(tabs.className).not.toContain("overflow-x-auto");
    for (const link of within(tabs).getAllByRole("link")) expect(link.className).toContain("flex-1");
  });
});

describe("which chat is open", () => {
  it("is the one asked for, else the newest; only Manager-level Roles and Admin open one outside the list", () => {
    expect(openChatId(chats, 209, false)).toBe(209);
    expect(openChatId(chats, undefined, false)).toBe(208);
    expect(openChatId(chats, 999, false)).toBe(208);
    expect(openChatId(chats, 999, true)).toBe(999);
    expect(openChatId([], undefined, true)).toBeUndefined();
  });
});
