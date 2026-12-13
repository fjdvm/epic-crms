// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { startPreparing } from "@/features/orders/actions";
import type { FulfilmentBoard, FulfilmentOrder } from "@/features/orders/fulfilment";
import { OrderBoardView } from "@/features/orders/order-board";
import { PHASE_PILLS } from "@/features/orders/order-phase";
import { PILL } from "@/features/tickets/pill";
import { OrderListView, type OrderListParams } from "@/features/orders/order-list";
import type { OrderList, OrderRow } from "@/features/orders/orders";
import { OrdersSkeleton } from "@/features/orders/orders-skeleton";
import { rememberView } from "@/features/orders/remember-view";
import { nextMove } from "@/features/orders/status-move";
import { chooseFilter } from "./filter-menu-helper";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/features/files/client", () => ({ uploadFile: vi.fn() }));
vi.mock("@/features/files/actions", () => ({ importDeliveryPhotoLink: vi.fn() }));
vi.mock("@/features/orders/actions", () => ({
  startPreparing: vi.fn(),
  dispatchOrder: vi.fn(),
  deliverOrder: vi.fn(),
}));
vi.mock("@/features/orders/remember-view", () => ({ rememberView: vi.fn(async () => {}) }));
const loadOrderToConfirm = vi.hoisted(() => vi.fn());
vi.mock("@/features/orders/confirm-order-actions", () => ({ loadOrderToConfirm }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function deferred<T>() {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (settle = resolve));
  return { promise, settle };
}

const card = (overrides: Partial<FulfilmentOrder>): FulfilmentOrder => ({
  id: 1042,
  createdAt: new Date("2026-10-20T00:00:00Z"),
  customerId: "c1",
  customerName: "Maria Santos",
  lines: [{ product: "Smooth tub", quantity: 2 }],
  total: 115_000,
  status: "paid",
  paymentLabel: "Paid",
  fulfillmentMethod: "delivery",
  paymentMethod: "gcash",
  deliveredAt: null,
  packedBy: null,
  failedOpen: false,
  courier: null,
  lalamove: null,
  cashToRecord: false,
  ...overrides,
});

const CARDS: OrderListParams = { tab: "all", page: 1, view: "cards" };

function board(orders: FulfilmentOrder[], canMove = true) {
  const value: FulfilmentBoard = { orders };
  return render(<OrderBoardView board={value} params={CARDS} canMove={canMove} />);
}

const cardFor = (id: number) => screen.getByRole("link", { name: `#${id}` }).closest("[data-order-card]") as HTMLElement;

const row = (overrides: Partial<OrderRow>): OrderRow => ({
  id: 2001,
  createdAt: new Date("2026-11-20T00:00:00Z"),
  customerId: "c1",
  customerName: "Maria Santos",
  lines: [{ product: "Halaya", quantity: 1 }],
  total: 35_500,
  status: "paid",
  paymentLabel: "Paid",
  paymentMethod: "gcash",
  amountDue: 35_500,
  ...overrides,
});

function list(rows: OrderRow[], canMove = true) {
  const value = {
    rows,
    counts: { all: rows.length },
    page: 1,
    pageSize: 25,
    totalPages: 1,
  } as unknown as OrderList;
  return render(<OrderListView list={value} params={{ tab: "all", page: 1 }} canMove={canMove} />);
}

describe("Cards / List toggle", () => {
  it("has a search box above the tabs that narrows the cards by Customer", () => {
    board([card({ id: 11, customerName: "Ana Reyes" }), card({ id: 12, customerName: "Ben Cruz" })]);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search Orders" }), { target: { value: "ben" } });
    expect(screen.queryByRole("link", { name: "#11" })).toBeNull();
    expect(screen.getByRole("link", { name: "#12" })).toBeTruthy();
  });

  it("stays on the Orders page both ways, keeping the tab", () => {
    list([row({})]);
    expect(screen.getByRole("link", { name: "Card view" }).getAttribute("href")).toBe("/orders?view=cards");
    expect(screen.getByRole("link", { name: "List view" }).getAttribute("aria-current")).toBe("page");

    cleanup();
    render(<OrderListView list={{ rows: [], counts: { all: 0 }, page: 1, pageSize: 25, totalPages: 1 } as unknown as OrderList} params={{ tab: "to-receive", page: 1 }} />);
    expect(screen.getByRole("link", { name: "Card view" }).getAttribute("href")).toBe("/orders?view=cards&tab=to-receive");
  });

  it("goes back to the table from the card view, and never links to Delivery", () => {
    board([card({}), card({ id: 7, status: "dispatched", failedOpen: true })]);
    // Named, since bare `/orders` opens the view last chosen.
    expect(screen.getByRole("link", { name: "List view" }).getAttribute("href")).toBe("/orders?view=list");
    expect(screen.getByRole("link", { name: "Card view" }).getAttribute("aria-current")).toBe("page");
    for (const link of screen.getAllByRole("link")) expect(link.getAttribute("href")).not.toMatch(/^\/fulfilment/);
  });

  it("remembers the view picked, so the Orders page opens in it next time", () => {
    list([row({})]);
    fireEvent.click(screen.getByRole("link", { name: "Card view" }));
    expect(document.cookie).toContain("creoms-orders-view=cards");
    expect(rememberView).toHaveBeenCalledWith("orders", "cards");

    fireEvent.click(screen.getByRole("link", { name: "List view" }));
    expect(document.cookie).toContain("creoms-orders-view=list");
    expect(rememberView).toHaveBeenLastCalledWith("orders", "list");
  });

  it("keeps tab and page links on the table without naming the view", () => {
    render(<OrderListView list={{ rows: [], counts: { all: 0 }, page: 1, pageSize: 25, totalPages: 1 } as unknown as OrderList} params={{ tab: "to-receive", page: 1 }} />);
    expect(screen.getByRole("link", { name: "List view" }).getAttribute("href")).toBe("/orders?view=list&tab=to-receive");
  });

  it("shows the board's frame at once while the card view loads", () => {
    render(<OrdersSkeleton params={CARDS} />);
    const loading = screen.getByRole("status", { name: "Loading Orders" });
    for (const column of ["To pay", "To ship", "To receive", "Completed"]) {
      expect(within(loading).getByRole("region", { name: column })).toBeTruthy();
    }
    expect(screen.getByRole("link", { name: "Card view" }).getAttribute("aria-current")).toBe("page");
  });
});

describe("the Orders board", () => {
  it("shows each Order's total beside the Customer, and says the delivery fee is still to come before it is quoted", () => {
    board([card({ id: 1, total: 115_000 }), card({ id: 2, status: "placed", paymentMethod: "cash-on-delivery", total: 30_000, feePending: true })]);
    expect(within(cardFor(1)).getByText("₱1,150.00")).toBeTruthy();
    expect(within(cardFor(1)).queryByText(/delivery fee/)).toBeNull();
    expect(cardFor(2).querySelector("[data-order-total]")?.textContent).toBe("₱300.00 + delivery fee");
  });

  it("has the same filter dropdowns as Delivery, narrowing cards and tab counts", () => {
    board([card({ id: 1, paymentMethod: "cash-on-delivery" }), card({ id: 2 })]);
    chooseFilter("Payment", "Cash on delivery");
    expect(screen.getByRole("link", { name: "#1" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "#2" })).toBeNull();
    expect(screen.getByRole("tab", { name: /^To ship/ }).textContent).toBe("To ship 1");
  });

  it("has the phase tabs, then Returns and All, opening on All with a column for each phase", () => {
    board([card({ id: 1, status: "awaiting payment" }), card({ id: 2, status: "cancelled" })]);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["To pay 1", "To ship 0", "To receive 0", "Delivered 0", "Completed 0", "Failed 0", "Cancelled 1", "Returns 0", "All 2"]);
    expect(screen.getByRole("tab", { name: /^All/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("link", { name: "#2" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /^Cancelled/ }));
    expect(screen.getByRole("link", { name: "#2" })).toBeTruthy();
  });

  it("has a column for each phase, and its cards open the Order", () => {
    board([card({ id: 4, status: "placed" }), card({ id: 1 }), card({ id: 2, status: "preparing" }), card({ id: 3, status: "dispatched" }), card({ id: 5, status: "dispatched", failedOpen: true })]);
    expect(within(screen.getByRole("region", { name: "To pay" })).getByRole("link", { name: "#4" })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "To ship" })).getByRole("link", { name: "#1" }).getAttribute("href")).toBe("/orders/1");
    expect(within(screen.getByRole("region", { name: "To ship" })).getByRole("link", { name: "#2" })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "To receive" })).getByRole("link", { name: "#3" })).toBeTruthy();
    // A Failed Order is on the Failed tab, with its red link, not among the deliveries on the way.
    expect(screen.queryByRole("link", { name: "#5" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /^Failed/ }));
    expect(within(cardFor(5)).getByRole("link", { name: "Failed delivery · resolve" })).toBeTruthy();
  });

  it("keeps a Delivered Order (Return window open) in the Completed column, newest delivery first", () => {
    const now = Date.now();
    board([
      card({ id: 6, status: "delivered", deliveredAt: new Date(now - 3600e3), completedAt: new Date(now - 3600e3) }),
      card({ id: 7, status: "received", deliveredAt: new Date(now - 72 * 3600e3), completedAt: new Date(now - 72 * 3600e3) }),
      card({ id: 8, status: "delivered", deliveredAt: new Date(now - 60e3), completedAt: new Date(now - 60e3) }),
    ]);
    const completed = screen.getByRole("region", { name: "Completed" });
    expect(within(completed).getAllByRole("link").map((l) => l.textContent).filter((t) => t?.startsWith("#"))).toEqual(["#8", "#6", "#7"]);
    expect(screen.queryByRole("region", { name: "Delivered" })).toBeNull();
    // The Delivered badge is teal, apart from To receive's blue and Completed's green (#938).
    expect(within(cardFor(6)).getByText("Delivered").className).toContain(PILL.teal);
    expect(within(cardFor(7)).getByText("Completed").className).toContain(PILL.green);
  });

  it("colours Delivered apart from To receive and Completed (#938)", () => {
    expect(PHASE_PILLS.delivered).toBe(PILL.teal);
    expect(new Set([PHASE_PILLS["to-receive"], PHASE_PILLS.delivered, PHASE_PILLS.completed]).size).toBe(3);
  });

  it("lets Staff confirm a Cash on Delivery Order in To pay right on the board, and says an online one waits for payment", () => {
    board([card({ id: 1, status: "placed", paymentMethod: "cash-on-delivery" }), card({ id: 2, status: "confirmed", paymentMethod: "gcash" })]);
    // A button above the card's link, not a link to the Order: clicking it never leaves the board.
    const confirm = within(cardFor(1)).getByRole("button", { name: "Confirm order" });
    expect(confirm.className).toContain("z-10");
    expect(within(cardFor(1)).queryByRole("link", { name: "Confirm order" })).toBeNull();
    expect(within(cardFor(2)).getByText("Waiting for the Customer to pay")).toBeTruthy();
    expect(within(cardFor(2)).queryByRole("button")).toBeNull();
  });

  it("opens the Order page's confirm dialog on the board, spinning while it reads the Order", async () => {
    const read = deferred<unknown>();
    loadOrderToConfirm.mockReturnValueOnce(read.promise);
    board([card({ id: 1, status: "placed", paymentMethod: "cash-on-delivery" })]);
    const confirm = within(cardFor(1)).getByRole("button", { name: "Confirm order" });
    fireEvent.click(confirm);
    expect(loadOrderToConfirm).toHaveBeenCalledWith(1);
    expect(confirm.getAttribute("aria-busy")).toBe("true");
    await act(async () => read.settle({
      ok: true,
      codFlags: [],
      order: {
        id: 1, status: "placed", paymentMethod: "cash-on-delivery", fulfillmentMethod: "delivery", subtotal: 30_000, deliveryFee: null,
        lalamoveQuote: 9_000, paymentAccounts: [], customer: { name: "Mark Gurrobat" }, address: null,
        lines: [{ id: 1, product: "Ube Halaya Smooth", size: "500 g", quantity: 1, price: 30_000 }],
      },
    }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Confirm Order #1?")).toBeTruthy();
    expect(within(dialog).getByText("Mark Gurrobat")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Confirm order" })).toBeTruthy();
    expect(confirm.getAttribute("aria-busy")).toBeNull();
  });

  it("says why when the Order can no longer be confirmed, and opens nothing", async () => {
    loadOrderToConfirm.mockResolvedValueOnce({ ok: false, reason: "This Order was already confirmed or changed. The board is catching up." });
    board([card({ id: 1, status: "placed", paymentMethod: "cash-on-delivery" })]);
    fireEvent.click(within(cardFor(1)).getByRole("button", { name: "Confirm order" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This Order was already confirmed or changed. The board is catching up."));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("labels each card with its phase and its button with where the Order is now", () => {
    board([card({ id: 1 }), card({ id: 2, status: "preparing" }), card({ id: 3, status: "dispatched" })]);
    expect(within(cardFor(1)).getByText("To ship")).toBeTruthy();
    expect(within(cardFor(1)).getByRole("button", { name: "To pack" })).toBeTruthy();
    expect(within(cardFor(2)).getByRole("button", { name: "Packed" })).toBeTruthy();
    expect(within(cardFor(3)).getByRole("button", { name: "To receive" })).toBeTruthy();
  });

  it("opens the next phase's dialog from the status button", () => {
    board([card({ id: 1 }), card({ id: 2, status: "preparing" })]);
    fireEvent.click(within(cardFor(1)).getByRole("button", { name: "To pack" }));
    expect(screen.getByRole("alertdialog", { name: "Pack Order #1?" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));

    fireEvent.click(within(cardFor(2)).getByRole("button", { name: "Packed" }));
    expect(screen.getByRole("alertdialog", { name: "Mark Order #2 as dispatched?" })).toBeTruthy();
  });

  it("marks the card Packed at once, and puts it back with the reason on refusal", async () => {
    const pending = deferred<Awaited<ReturnType<typeof startPreparing>>>();
    vi.mocked(startPreparing).mockReturnValue(pending.promise);
    board([card({})]);
    fireEvent.click(within(cardFor(1042)).getByRole("button", { name: "To pack" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Pack order" }));

    // Until the server answers, the button spins and cannot be pressed again.
    const saving = within(cardFor(1042)).getByRole("button", { name: "Packed" }) as HTMLButtonElement;
    expect(saving.disabled).toBe(true);
    expect(saving.getAttribute("aria-busy")).toBe("true");
    expect(within(saving).getByTestId("status-saving")).toBeTruthy();

    await act(async () => pending.settle({ ok: false, reason: "IMS deduction could not be confirmed. Refresh before retrying." }));
    expect(toast.error).toHaveBeenCalledWith("IMS deduction could not be confirmed. Refresh before retrying.");
    await waitFor(() => expect(within(cardFor(1042)).getByRole("button", { name: "To pack" })).toBeTruthy());
    const back = within(cardFor(1042)).getByRole("button", { name: "To pack" }) as HTMLButtonElement;
    expect(back.disabled).toBe(false);
    expect(within(cardFor(1042)).queryByTestId("status-saving")).toBeNull();
    expect(startPreparing).toHaveBeenCalledWith(1042);
  });

  it("stops spinning once the server confirms the move", async () => {
    const pending = deferred<Awaited<ReturnType<typeof startPreparing>>>();
    vi.mocked(startPreparing).mockReturnValue(pending.promise);
    const { rerender } = board([card({})]);
    fireEvent.click(within(cardFor(1042)).getByRole("button", { name: "To pack" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Pack order" }));
    expect(within(cardFor(1042)).getByTestId("status-saving")).toBeTruthy();

    // The server confirms, and the refreshed board carries the Order as Packed.
    rerender(<OrderBoardView board={{ orders: [card({ status: "preparing" })] }} params={CARDS} canMove />);
    await act(async () => pending.settle({ ok: true, order: { id: 1042, status: "preparing", deliveryFeeInCentavos: null } }));
    const packed = within(cardFor(1042)).getByRole("button", { name: "Packed" }) as HTMLButtonElement;
    expect(packed.disabled).toBe(false);
    expect(within(cardFor(1042)).queryByTestId("status-saving")).toBeNull();
  });

  it("shows a read-only status, with no button, to people without the Fulfilment Module", () => {
    board([card({})], false);
    expect(within(cardFor(1042)).queryByRole("button")).toBeNull();
    expect(within(cardFor(1042)).getAllByText("To pack").length).toBeGreaterThan(0);
  });

  it("shows Lalamove's stage under To receive's button while Lalamove's own booking is out, and still marks it delivered", () => {
    board([card({ status: "dispatched", lalamoveLive: true, courier: { name: "Lalamove", trackingUrl: "https://share.lalamove.com/ll1", rider: null }, lalamove: { status: "PICKED_UP", updatedAt: new Date() } })]);
    const stages = within(cardFor(1042)).getByRole("list", { name: "Lalamove delivery stage" });
    fireEvent.click(within(cardFor(1042)).getByRole("button", { name: "To receive" }));
    const dialog = screen.getByRole("alertdialog", { name: "Mark Order #1042 as delivered?" });
    expect(within(dialog).queryByLabelText(/Courier's delivery link/)).toBeNull();
    expect(within(dialog).getByRole("link", { name: "https://share.lalamove.com/ll1" })).toBeTruthy();
    expect(within(stages).getByText("Picked up").closest("li")?.getAttribute("aria-current")).toBe("step");
  });

  it("offers no button on a completed Order", () => {
    board([card({ status: "delivered", deliveredAt: new Date() })]);
    fireEvent.click(screen.getByRole("tab", { name: /^Completed \d/ }));
    expect(within(cardFor(1042)).queryByRole("button")).toBeNull();
  });
});

describe("the status button in the list", () => {
  it("is a button with the current status where there is a next phase, and a plain pill otherwise", () => {
    list([row({ id: 1 }), row({ id: 2, status: "delivered" }), row({ id: 3, status: "placed", paymentLabel: "Unpaid" })]);
    const rowOf = (id: number) => screen.getByRole("link", { name: `#${id}` }).closest("[data-order-row]") as HTMLElement;
    expect(within(rowOf(1)).getByRole("button", { name: "To pack" })).toBeTruthy();
    expect(within(rowOf(2)).queryByRole("button")).toBeNull();
    expect(within(rowOf(2)).getByText("Completed")).toBeTruthy();
    expect(within(rowOf(3)).queryByRole("button")).toBeNull();
    expect(within(rowOf(3)).getByText("To pay")).toBeTruthy();
  });

  it("is a plain pill for people without the Fulfilment Module", () => {
    list([row({ id: 1, status: "preparing" })], false);
    expect(screen.queryByRole("button", { name: "Packed" })).toBeNull();
    expect(screen.getAllByText("Packed").length).toBeGreaterThan(0);
  });

  it("packs a paid Order from the list, optimistically, with rollback on refusal", async () => {
    const pending = deferred<Awaited<ReturnType<typeof startPreparing>>>();
    vi.mocked(startPreparing).mockReturnValue(pending.promise);
    list([row({ id: 9 })]);
    fireEvent.click(screen.getByRole("button", { name: "To pack" }));
    fireEvent.click(within(screen.getByRole("alertdialog", { name: "Pack Order #9?" })).getByRole("button", { name: "Pack order" }));
    expect((screen.getByRole("button", { name: "Packed" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(screen.getByRole("button", { name: "Packed" })).getByTestId("status-saving")).toBeTruthy();

    await act(async () => pending.settle({ ok: false, reason: "The stock could not be deducted." }));
    expect(toast.error).toHaveBeenCalledWith("The stock could not be deducted.");
    await waitFor(() => expect(screen.getByRole("button", { name: "To pack" })).toBeTruthy());
  });
});

describe("nextMove", () => {
  it("follows the board's phases", () => {
    expect(nextMove({ status: "paid", paymentMethod: "gcash" })).toBe("preparing");
    expect(nextMove({ status: "confirmed", paymentMethod: "cash-on-delivery" })).toBe("preparing");
    expect(nextMove({ status: "confirmed", paymentMethod: "gcash" })).toBeNull();
    expect(nextMove({ status: "preparing" })).toBe("dispatched");
    expect(nextMove({ status: "dispatched" })).toBe("delivered");
    // Staff may mark a live Lalamove booking delivered by hand (owner's decision, 2026-12-08); an open failed delivery may not.
    expect(nextMove({ status: "dispatched", lalamoveLive: true })).toBe("delivered");
    expect(nextMove({ status: "dispatched", lalamoveLive: true, failedOpen: true })).toBeNull();
    expect(nextMove({ status: "delivered" })).toBeNull();
  });
});

describe("withLiveStatus", () => {
  it("starts the Return window when Mark as delivered is confirmed, so the Order reads Delivered at once", async () => {
    const { withLiveStatus } = await import("@/features/orders/order-live");
    const { phaseOf } = await import("@/features/orders/order-phase");
    const before = { status: "dispatched", paymentMethod: "gcash", failedOpen: false, completedAt: null, windowExtended: false };
    const live = withLiveStatus(before, "delivered");
    expect(live.completedAt).toBeInstanceOf(Date);
    expect(phaseOf(live)).toBe("delivered");
    // A stored delivered Order keeps its own time.
    const old = new Date("2026-10-01T00:00:00Z");
    expect(withLiveStatus({ ...before, status: "delivered", completedAt: old }, "delivered").completedAt).toBe(old);
  });
});

describe("Select mode on the Orders board (owner's request, 2026-12-13)", () => {
  it("ticks a card by clicking it while selecting, shows Select all, and stops with Esc", () => {
    board([card({ id: 1 }), card({ id: 2 })]);
    expect(screen.queryByRole("checkbox", { name: "Select all" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect(screen.getByRole("checkbox", { name: "Select all" })).toBeTruthy();
    fireEvent.click(within(cardFor(1)).getByRole("button", { name: "Select Order #1" }));
    expect(screen.getByText("1 Order selected")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pack 1 Order" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("checkbox", { name: "Select all" })).toBeNull();
    expect(within(cardFor(1)).queryByRole("button", { name: "Select Order #1" })).toBeNull();
  });
});
