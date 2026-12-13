// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deliverOrder, dispatchOrder, startPreparing } from "@/features/orders/actions";
import Loading from "@/app/(app)/delivery/loading";
import { allowsDrop, FulfilmentBoardView } from "@/features/orders/fulfilment-board";
import type { FulfilmentBoard, FulfilmentOrder } from "@/features/orders/fulfilment";
import { OrderDetailView } from "@/features/orders/order-detail";
import type { OrderDetail } from "@/features/orders/orders";
import { chooseFilter } from "./filter-menu-helper";
import { manilaLocalNow } from "@/features/orders/dispatch-record";

const ARRIVAL = manilaLocalNow(Date.now() + 3 * 3_600_000);

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/features/orders/actions", () => ({
  quoteDeliveryFee: vi.fn(),
  cancelOrder: vi.fn(),
  startPreparing: vi.fn(),
  loadPackingSlip: vi.fn(),
  dispatchOrder: vi.fn(),
  deliverOrder: vi.fn(),
}));
/** jsdom has no layout to drag across, so tests hand the real board the drop the library would report. */
const drag = vi.hoisted(() => ({ end: null as unknown as (result: unknown) => void }));
vi.mock("@hello-pangea/dnd", async (importOriginal) => {
  const real = await importOriginal<typeof import("@hello-pangea/dnd")>();
  return {
    ...real,
    DragDropContext: (props: React.ComponentProps<typeof real.DragDropContext>) => {
      drag.end = props.onDragEnd as (result: unknown) => void;
      return <real.DragDropContext {...props} />;
    },
  };
});
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const card = (overrides: Partial<FulfilmentOrder>): FulfilmentOrder => ({
  id: 1042,
  createdAt: new Date("2026-10-20T00:00:00Z"),
  customerId: "c1",
  customerName: "Maria Santos",
  lines: [{ product: "Smooth tub", quantity: 2 }, { product: "Powder", quantity: 1 }],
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

type Columns = Partial<Record<"ready" | "preparing" | "dispatched" | "delivered", FulfilmentOrder[]>>;

/** Renders the board on its default All active tab; the keys only group Orders for readability. */
function board(columns: Columns) {
  const value: FulfilmentBoard = { orders: Object.values(columns).flat() };
  return render(<FulfilmentBoardView board={value} />);
}

const PROOF = "https://share.lalamove.com/delivered";
/** A manual booking is marked delivered with the courier's delivery page (owner's decision, 2026-12-06). */
const giveLink = (dialog: HTMLElement, link = PROOF) =>
  fireEvent.change(within(dialog).getByLabelText("Courier's delivery link"), { target: { value: link } });

const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name: new RegExp(`^${name} \\d`) }));
const cardFor = (id: number) => screen.getByRole("link", { name: `#${id}` }).closest("[data-fulfilment-card]") as HTMLElement;
const column = (name: string) => screen.getByRole("region", { name });
const links = (el: HTMLElement) => within(el).queryAllByRole("link").map((l) => l.textContent);
const dropOn = (id: number, from: string, to: string | null) =>
  act(() => drag.end({ draggableId: String(id), source: { droppableId: from, index: 0 }, destination: to && { droppableId: to, index: 0 } }));

describe("the Fulfilment board", () => {
  it("narrows the cards, the columns and the tab counts with the filter dropdowns", () => {
    board({ ready: [
      card({ id: 1, status: "paid", paymentMethod: "cash-on-delivery" }),
      card({ id: 2, status: "paid" }),
      card({ id: 3, status: "dispatched", courier: { name: "Grab", trackingUrl: null, rider: null } }),
    ] });
    chooseFilter("Courier", "Grab");
    expect(screen.queryByRole("link", { name: "#1" })).toBeNull();
    expect(screen.queryByRole("link", { name: "#2" })).toBeNull();
    expect(within(column("To receive")).getByRole("link", { name: "#3" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^To ship/ }).textContent).toBe("To ship 0");
  });

  it("narrows the board by Order no., Customer or item with the search box, as on Customers", () => {
    board({ ready: [
      card({ id: 1, status: "paid", customerName: "Ana Reyes", lines: [{ product: "Ube Halaya Smooth", quantity: 1 }] }),
      card({ id: 2, status: "paid", customerName: "Ben Cruz", lines: [{ product: "80 Mesh Ube Powder", quantity: 1 }] }),
    ] });
    const search = screen.getByRole("searchbox", { name: "Search Orders" });
    fireEvent.change(search, { target: { value: "powder" } });
    expect(screen.queryByRole("link", { name: "#1" })).toBeNull();
    expect(screen.getByRole("link", { name: "#2" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^To ship/ }).textContent).toBe("To ship 1");
    fireEvent.change(search, { target: { value: "ana" } });
    expect(screen.getByRole("link", { name: "#1" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "#2" })).toBeNull();
    fireEvent.change(search, { target: { value: "#2" } });
    expect(screen.getByRole("link", { name: "#2" })).toBeTruthy();
  });

  it("has the Delivery tabs with their counts, named in the phases' wording, and no To pay", () => {
    board({
      ready: [card({ id: 1 }), card({ id: 2, status: "confirmed", paymentMethod: "cash-on-delivery", paymentLabel: "Unpaid" })],
      preparing: [card({ id: 3, status: "preparing" })],
    });

    const names = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(names).toEqual(["All active 3", "To ship 3", "To receive 0", "Failed 0", "Delivered 0", "Completed 0", "Cancelled 0", "Returns 0", "All 3"]);
    for (const old of ["To pay", "To pack", "Preparing", "Out for delivery"]) {
      expect(screen.queryByRole("tab", { name: new RegExp(`^${old}`) })).toBeNull();
    }
  });

  it("opens the Order from anywhere on its card; the failed-delivery link keeps its own target", () => {
    board({ dispatched: [card({ id: 5, status: "dispatched", failedOpen: true })] });
    tab("All");
    const c = cardFor(5);
    expect(c.className).toContain("relative");
    expect(within(c).getByRole("link", { name: "#5" }).className).toContain("after:inset-0");
    expect(within(c).getByRole("link", { name: /Failed delivery/ }).className).toContain("z-10");
  });

  it("badges an open unreachable failure on the board card, and not damage in transit", () => {
    board({ dispatched: [
      card({ id: 5, status: "dispatched", failedOpen: true, failedReason: "Recipient unreachable" }),
      card({ id: 6, status: "dispatched", failedOpen: true, failedReason: "Damaged in transit" }),
    ] });
    tab("All");
    expect(within(cardFor(5)).getByText("Customer unreachable")).toBeTruthy();
    expect(within(cardFor(6)).queryByText("Customer unreachable")).toBeNull();
  });

  it("filters the same Orders by tab: Failed only on Failed, Completed apart from the rest", () => {
    board({
      ready: [card({ id: 1 })],
      dispatched: [card({ id: 3, status: "dispatched" }), card({ id: 5, status: "dispatched", failedOpen: true })],
      delivered: [card({ id: 4, status: "delivered", deliveredAt: new Date("2026-10-21T00:00:00Z") })],
    });

    tab("To ship");
    expect(screen.getByRole("link", { name: "#1" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "#3" })).toBeNull();
    tab("To receive");
    expect(screen.getByRole("link", { name: "#3" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "#5" })).toBeNull();
    tab("Failed");
    expect(screen.queryByRole("link", { name: "#3" })).toBeNull();
    expect(screen.getByRole("link", { name: "#5" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Failed delivery/ }).getAttribute("href")).toBe("/orders/5/failed-delivery");
    // An open failed delivery is rebooked on the Order, never marked delivered from its card.
    expect(within(cardFor(5)).queryByRole("button", { name: /Mark as delivered/ })).toBeNull();
    tab("Completed");
    expect(screen.getByRole("link", { name: "#4" })).toBeTruthy();
    tab("All active");
    expect(within(column("Completed")).getByRole("link", { name: "#4" })).toBeTruthy();
    tab("All");
    expect(screen.getByRole("link", { name: "#4" })).toBeTruthy();
  });

  it("names a dispatched Order To receive, never by its stored status", () => {
    board({
      dispatched: [card({ id: 3, status: "dispatched" })],
    });
    expect(within(cardFor(3)).getByText("To receive")).toBeTruthy();
    expect(column("To receive")).toBeTruthy();
    expect(screen.queryByText("Dispatched")).toBeNull();
  });

  it("shows each card's number, status, Customer, items and how it is fulfilled and paid, and links to its Order", () => {
    board({ ready: [card({})] });

    expect(screen.getByRole("link", { name: "#1042" }).getAttribute("href")).toBe("/delivery/1042");
    const el = cardFor(1042);
    expect(within(el).getByText("To ship")).toBeTruthy();
    expect(within(el).getByText("To pack")).toBeTruthy();
    expect(within(el).getByText("Maria Santos")).toBeTruthy();
    expect(within(el).getByText("Smooth tub ×2, Powder ×1")).toBeTruthy();
    expect(within(el).getByText("Delivery · GCash")).toBeTruthy();
  });

  it("shows each Order's total beside the Customer, on active and delivered cards", () => {
    board({ ready: [card({ id: 1, total: 115_000 })], delivered: [card({ id: 2, status: "delivered", deliveredAt: new Date("2026-10-21T03:00:00Z"), total: 30_000 })] });
    expect(cardFor(1).querySelector("[data-order-total]")?.textContent).toBe("₱1,150.00");
    tab("Completed");
    expect(cardFor(2).querySelector("[data-order-total]")?.textContent).toBe("₱300.00");
  });

  it("shows when a delivered Order was delivered", () => {
    board({ delivered: [card({ status: "delivered", deliveredAt: new Date("2026-10-21T03:00:00Z") })] });
    tab("Completed");

    expect(within(cardFor(1042)).getByText("Delivered 21 Oct 2026")).toBeTruthy();
  });

  it("offers each card only its next move, and none once delivered", () => {
    board({
      ready: [card({ id: 1 })],
      preparing: [card({ id: 2, status: "preparing" })],
      dispatched: [card({ id: 3, status: "dispatched" })],
      delivered: [card({ id: 4, status: "delivered", deliveredAt: new Date("2026-10-21T00:00:00Z") })],
    });

    tab("All");
    const buttons = (id: number) => within(cardFor(id)).queryAllByRole("button").map((b) => b.textContent);
    expect(buttons(1)).toEqual(["Pack order"]);
    expect(buttons(2)).toEqual(["Mark as dispatched"]);
    expect(buttons(3)).toEqual(["Mark as delivered"]);
    expect(buttons(4)).toEqual([]);
  });

  it("says so when a column is empty", () => {
    board({});
    tab("To ship");

    expect(screen.getByText("No Orders here.")).toBeTruthy();
  });

  it("asks for no courier on a delivery, but a dispatch asks for the booking", () => {
    board({
      preparing: [card({ id: 3, status: "preparing" })],
      dispatched: [card({ id: 2, status: "dispatched" })],
    });
    for (const id of [2]) {
      fireEvent.click(within(cardFor(id)).getByRole("button", { name: "Mark as delivered" }));
      const dialog = screen.getByRole("alertdialog");
      // Only the courier's delivery page is asked for: no courier or rider fields.
      expect(within(dialog).queryAllByRole("textbox")).toHaveLength(1);
      expect(within(dialog).getByLabelText("Courier's delivery link")).toBeTruthy();
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    }
    fireEvent.click(within(cardFor(3)).getByRole("button", { name: "Mark as dispatched" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByRole("radio", { name: "Lalamove" })).toBeTruthy();
    // The link and every rider detail are required, with the red asterisk on the label.
    for (const label of ["Booking share link", "Rider name", "Rider contact", "Plate no."]) {
      const input = within(dialog).getByLabelText(label);
      expect(input.getAttribute("aria-required"), label).toBe("true");
      expect(within(dialog).getByText(label).className, label).toContain("after:content-['*']");
    }
  });
});

/** A Server Action the test settles by hand, so what shows while it runs can be checked. */
function deferred<T>() {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (settle = resolve));
  return { promise, settle };
}

const moved = (id: number, status: string) => ({ ok: true as const, order: { id, status, deliveryFeeInCentavos: null } });

describe("moving an Order on the board", () => {
  it("asks before starting preparation, and sends nothing if Staff cancel", () => {
    board({ ready: [card({})] });
    fireEvent.click(within(cardFor(1042)).getByRole("button", { name: "Pack order" }));

    const dialog = screen.getByRole("alertdialog", { name: "Pack Order #1042?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(startPreparing).not.toHaveBeenCalled();
  });

  it("sends the typed COD amount with a delivery, and cannot confirm an unreadable one", async () => {
    vi.mocked(deliverOrder).mockResolvedValue(moved(1042, "delivered"));
    board({ dispatched: [card({ status: "dispatched", paymentMethod: "cash-on-delivery", total: 115_000 })] });
    fireEvent.click(within(cardFor(1042)).getByRole("button", { name: "Mark as delivered" }));
    const dialog = screen.getByRole("alertdialog");
    const amount = within(dialog).getByLabelText("Payment collected (₱)") as HTMLInputElement;
    expect(amount.value).toBe("1150.00");
    fireEvent.change(amount, { target: { value: "abc" } });
    expect((within(dialog).getByRole("button", { name: "Mark as delivered" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("marks an Order delivered following the Figma dialog, saying the store emails the Customer and asks for Feedback", async () => {
    vi.mocked(deliverOrder).mockResolvedValue(moved(1042, "delivered"));
    board({ dispatched: [card({ status: "dispatched" })] });
    fireEvent.click(within(cardFor(1042)).getByRole("button", { name: "Mark as delivered" }));

    const dialog = screen.getByRole("alertdialog", { name: "Mark Order #1042 as delivered?" });
    expect(within(dialog).getByText(/Feedback request/)).toBeTruthy();
    giveLink(dialog, ` ${PROOF} `);
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark as delivered" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Order #1042 delivered."));
    expect(deliverOrder).toHaveBeenCalledTimes(1);
    expect(vi.mocked(deliverOrder).mock.calls[0]).toEqual([1042, PROOF, undefined]);
  });

  it("is offered beside Lalamove's stage while Lalamove's own booking is out (owner's decision, 2026-12-08)", () => {
    board({ dispatched: [card({ status: "dispatched", lalamoveLive: true, lalamove: { status: "ASSIGNING_DRIVER", updatedAt: new Date() } })] });
    const stages = within(cardFor(1042)).getByRole("list", { name: "Lalamove delivery stage" });
    expect(within(cardFor(1042)).getByRole("button", { name: "Mark as delivered" })).toBeTruthy();
    expect(within(stages).getAllByRole("listitem").map((step) => step.textContent)).toEqual(["Assigning", "On going", "Picked up", "Delivered"]);
    expect(within(stages).getByText("Assigning").closest("li")?.getAttribute("aria-current")).toBe("step");
  });

  it("uses the share link from dispatch as the proof without asking again, and rolls the card back with the reason when the store refuses", async () => {
    const pending = deferred<Awaited<ReturnType<typeof deliverOrder>>>();
    vi.mocked(deliverOrder).mockReturnValue(pending.promise);
    const share = "https://share.lalamove.com/ll1";
    board({ dispatched: [card({ status: "dispatched", lalamoveLive: true, courier: { name: "Lalamove", trackingUrl: share, rider: null }, lalamove: { status: "PICKED_UP", updatedAt: new Date() } })] });
    fireEvent.click(within(cardFor(1042)).getByRole("button", { name: "Mark as delivered" }));
    const dialog = screen.getByRole("alertdialog", { name: "Mark Order #1042 as delivered?" });
    expect(within(dialog).queryByLabelText(/Courier's delivery link/)).toBeNull();
    expect(within(dialog).getByRole("link", { name: share }).getAttribute("href")).toBe(share);
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark as delivered" }));
    expect(within(column("Completed")).getByRole("link", { name: "#1042" })).toBeTruthy();

    await act(async () => pending.settle({ ok: false, reason: "Lalamove already reported this Order. Refresh it." }));
    expect(toast.error).toHaveBeenCalledWith("Lalamove already reported this Order. Refresh it.");
    await waitFor(() => expect(within(column("To receive")).getByRole("link", { name: "#1042" })).toBeTruthy());
    expect(vi.mocked(deliverOrder).mock.calls[0]).toEqual([1042, undefined, undefined]);
  });

  it("asks for no second link on a manual booking: the link given at dispatch is the proof (owner's decision, 2026-12-09)", async () => {
    vi.mocked(deliverOrder).mockResolvedValue(moved(1042, "delivered"));
    board({ dispatched: [card({ status: "dispatched", courier: { name: "Grab", trackingUrl: "https://grab.test/1", rider: null } })] });
    fireEvent.click(within(cardFor(1042)).getByRole("button", { name: "Mark as delivered" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).queryByLabelText(/Courier's delivery link/)).toBeNull();
    expect(within(dialog).getByText(/courier link from dispatch as the proof/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark as delivered" }));
    await waitFor(() => expect(deliverOrder).toHaveBeenCalledWith(1042, undefined, undefined));
  });

  it.each([
    ["ON_GOING", "On going"],
    ["PICKED_UP", "Picked up"],
  ])("marks %s as the current Lalamove stage", (status, current) => {
    board({ dispatched: [card({ status: "dispatched", lalamoveLive: true, lalamove: { status, updatedAt: new Date() } })] });
    const stages = within(cardFor(1042)).getByRole("list", { name: "Lalamove delivery stage" });
    expect(within(stages).getAllByRole("listitem").filter((step) => step.getAttribute("aria-current") === "step").map((step) => step.textContent)).toEqual([current]);
  });

  it("cannot confirm delivery until an https link to the courier's page is given, and says so", () => {
    board({ dispatched: [card({ status: "dispatched" })] });
    fireEvent.click(within(cardFor(1042)).getByRole("button", { name: "Mark as delivered" }));
    const dialog = screen.getByRole("alertdialog");
    const confirm = within(dialog).getByRole("button", { name: "Mark as delivered" }) as HTMLButtonElement;
    expect(within(dialog).queryByLabelText("Delivery photo")).toBeNull();
    expect(confirm.disabled).toBe(true);

    giveLink(dialog, "http://share.lalamove.com/delivered");
    expect(within(dialog).getByRole("alert").textContent).toBe("Paste the courier's delivery page as a web address starting with https://.");
    expect(confirm.disabled).toBe(true);
    giveLink(dialog);
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(confirm.disabled).toBe(false);
  });

  it("shows the Order packed at once, and rolls it back with the reason on refusal", async () => {
    const pending = deferred<Awaited<ReturnType<typeof startPreparing>>>();
    vi.mocked(startPreparing).mockReturnValue(pending.promise);
    board({ ready: [card({})] });
    fireEvent.click(within(cardFor(1042)).getByRole("button", { name: "Pack order" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Pack order" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    // Until the server answers, the next button spins inside and cannot be pressed.
    const next = within(cardFor(1042)).getByRole("button", { name: "Mark as dispatched" }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    expect(next.getAttribute("aria-busy")).toBe("true");
    expect(next.querySelector(".animate-spin")).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
    await act(async () => pending.settle({ ok: false, reason: "IMS deduction could not be confirmed. Refresh before retrying." }));
    expect(toast.error).toHaveBeenCalledWith("IMS deduction could not be confirmed. Refresh before retrying.");
    await waitFor(() => expect(within(cardFor(1042)).getByRole("button", { name: "Pack order" })).toBeTruthy());
    const back = within(cardFor(1042)).getByRole("button", { name: "Pack order" }) as HTMLButtonElement;
    expect(back.disabled).toBe(false);
    expect(back.querySelector(".animate-spin")).toBeNull();
  });

  it("shows who packed an Order on its board card", () => {
    board({ preparing: [card({ status: "preparing", packedBy: { name: "Liza B." } })] });
    expect(within(cardFor(1042)).getByText("Packed by Liza B.")).toBeTruthy();
  });

  it("packs once the server confirms", async () => {
    vi.mocked(startPreparing).mockResolvedValue(moved(1042, "preparing"));
    board({ ready: [card({})] });
    fireEvent.click(within(cardFor(1042)).getByRole("button", { name: "Pack order" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Pack order" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Order #1042 packed."));
    expect(startPreparing).toHaveBeenCalledWith(1042);
  });

  it("shows a refusal's reason and leaves the card where it was", async () => {
    const reason = "Only a dispatched Order can be delivered; it may have already changed. Refresh it before trying again.";
    vi.mocked(deliverOrder).mockResolvedValue({ ok: false, reason });
    board({ dispatched: [card({ status: "dispatched" })] });
    fireEvent.click(within(cardFor(1042)).getByRole("button", { name: "Mark as delivered" }));
    giveLink(screen.getByRole("alertdialog"));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Mark as delivered" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason));
    expect(toast.success).not.toHaveBeenCalled();
    tab("To receive");
    await waitFor(() => expect(screen.getByRole("link", { name: "#1042" })).toBeTruthy());
    expect(refresh).toHaveBeenCalled();
  });
});

describe("the All active board", () => {
  const everyPhase = () =>
    board({
      ready: [card({ id: 1 })],
      preparing: [card({ id: 2, status: "preparing" })],
      dispatched: [card({ id: 3, status: "dispatched" }), card({ id: 5, status: "dispatched", failedOpen: true })],
      delivered: [card({ id: 4, status: "delivered", deliveredAt: new Date("2026-10-21T00:00:00Z") })],
    });

  // Card links: the number, then a Failed Order's own link.
  const numbers = (el: HTMLElement) => links(el).filter((l) => l?.startsWith("#"));

  it("has a column for To ship, To receive and Completed, each holding its own Orders", () => {
    everyPhase();
    expect(screen.queryByRole("region", { name: "To pay" })).toBeNull();
    expect(numbers(column("To ship"))).toEqual(["#1", "#2"]);
    // A Failed Order is only on Failed until it is rebooked.
    expect(numbers(column("To receive"))).toEqual(["#3"]);
    expect(screen.queryByRole("link", { name: "#5" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Failed" })).toBeNull();
    expect(numbers(column("Completed"))).toEqual(["#4"]);
  });

  it("puts a card marked delivered in the Completed column at once, beside the Delivered ones", async () => {
    const pending = deferred<Awaited<ReturnType<typeof deliverOrder>>>();
    vi.mocked(deliverOrder).mockReturnValue(pending.promise);
    const now = Date.now();
    board({
      dispatched: [card({ id: 3, status: "dispatched" })],
      delivered: [card({ id: 4, status: "delivered", deliveredAt: new Date(now - 3600e3), completedAt: new Date(now - 3600e3) })],
    });
    expect(numbers(column("Completed"))).toEqual(["#4"]);
    dropOn(3, "to-receive", "completed");
    const dialog = screen.getByRole("alertdialog");
    giveLink(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: /Mark as delivered/ }));
    expect(numbers(column("Completed"))).toEqual(["#3", "#4"]);
    expect(numbers(column("To receive"))).toEqual([]);
    await act(async () => pending.settle(moved(3, "delivered")));
  });

  it("lists Delivered Orders on the Delivered tab, newest delivery first, apart from Completed", () => {
    const now = Date.now();
    board({
      delivered: [
        card({ id: 6, status: "delivered", deliveredAt: new Date(now - 3600e3), completedAt: new Date(now - 3600e3) }),
        card({ id: 8, status: "delivered", deliveredAt: new Date(now - 60e3), completedAt: new Date(now - 60e3) }),
        card({ id: 7, status: "received", deliveredAt: new Date(now - 72 * 3600e3), completedAt: new Date(now - 72 * 3600e3) }),
      ],
    });
    tab("Delivered");
    expect(screen.getAllByRole("link").map((l) => l.textContent).filter((t) => t?.startsWith("#"))).toEqual(["#8", "#6"]);
    tab("Completed");
    expect(screen.getAllByRole("link").map((l) => l.textContent).filter((t) => t?.startsWith("#"))).toEqual(["#7"]);
  });

  it("keeps the other tabs as one grid", () => {
    everyPhase();
    tab("To ship");
    expect(screen.queryByRole("region", { name: "To receive" })).toBeNull();
    expect(screen.getByRole("link", { name: "#2" })).toBeTruthy();
  });

  it("gives each phase's button its own colour", () => {
    everyPhase();
    const classes = (id: number, name: string) => within(cardFor(id)).getByRole("button", { name }).className;
    expect(classes(1, "Pack order")).toContain("bg-primary");
    expect(classes(2, "Mark as dispatched")).toContain("bg-[#1d4ed8]");
    expect(classes(2, "Mark as dispatched")).not.toContain("bg-primary");
    expect(classes(3, "Mark as delivered")).toContain("bg-[#15803d]");
    expect(classes(3, "Mark as delivered")).not.toContain("bg-primary");
  });

  it.each([
    ["to-ship", "to-receive", true],
    ["to-receive", "completed", true],
    ["to-ship", "completed", false],
    ["to-receive", "to-ship", false],
    ["to-ship", "to-ship", false],
    ["completed", "to-receive", false],
  ])("allows a drag from %s to %s: %s", (from, to, allowed) => {
    expect(allowsDrop(from, to)).toBe(allowed);
  });

  it("asks with the move's own dialog after a drop, and Cancel leaves the card where it was", () => {
    everyPhase();
    dropOn(1, "to-ship", "to-receive");

    const dialog = screen.getByRole("alertdialog", { name: "Pack Order #1?" });
    expect(startPreparing).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(numbers(column("To ship"))).toEqual(["#1", "#2"]);
    expect(startPreparing).not.toHaveBeenCalled();
  });

  it("moves the dropped card at once on confirm, and puts it back with the reason on refusal", async () => {
    const pending = deferred<Awaited<ReturnType<typeof startPreparing>>>();
    vi.mocked(startPreparing).mockReturnValue(pending.promise);
    everyPhase();
    dropOn(1, "to-ship", "to-receive");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Pack order" }));

    // Packed at once: still To ship, its button now the dispatch.
    expect(within(cardFor(1)).getByText("Packed")).toBeTruthy();
    expect(within(cardFor(1)).getByRole("button", { name: "Mark as dispatched" })).toBeTruthy();
    await act(async () => pending.settle({ ok: false, reason: "Out of stock." }));
    expect(toast.error).toHaveBeenCalledWith("Out of stock.");
    await waitFor(() => expect(within(cardFor(1)).getByText("To pack")).toBeTruthy());
  });

  it.each([
    [3, "to-receive", "to-ship"],
    [2, "to-ship", null],
    [1, "to-ship", "completed"],
  ])("does nothing when Order %s is dropped from %s on %s", (id, from, to) => {
    everyPhase();
    dropOn(id, from, to);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("pages a long column 20 at a time, leaving the others alone", () => {
    board({
      ready: Array.from({ length: 21 }, (_, i) => card({ id: 100 + i })),
      preparing: [card({ id: 2, status: "preparing" })],
      dispatched: [card({ id: 3, status: "dispatched" })],
    });
    const ready = column("To ship");
    expect(links(ready)).toHaveLength(20);
    fireEvent.click(within(ready).getByRole("button", { name: "Next page" }));
    expect(links(ready)).toEqual(["#120", "#2"]);
    expect(links(column("To receive"))).toEqual(["#3"]);
    expect(within(column("To receive")).queryByRole("button", { name: "Next page" })).toBeNull();
  });

  it("pages the grid of another tab, and starts again at page 1 on a new tab", () => {
    board({ ready: Array.from({ length: 21 }, (_, i) => card({ id: 100 + i })) });
    tab("To ship");
    expect(screen.getByText("Showing 1–20 of 21 Orders")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Showing 21–21 of 21 Orders")).toBeTruthy();
    tab("All");
    expect(screen.getByText("Showing 1–20 of 21 Orders")).toBeTruthy();
  });

  it.each([
    ["the board", () => everyPhase()],
  ])("keeps What each move does folded away on %s, to be opened when wanted", (_where, show) => {
    show();
    const panel = screen.getByText("What each move does").closest("details") as HTMLDetailsElement;
    expect(panel.open).toBe(false);
    expect(within(panel).getByText("To ship: To pack → Packed → To receive")).toBeTruthy();
  });

  it("shows the Delivery list's headings and rows at once while loading", () => {
    render(<Loading />);
    expect(screen.getByRole("status", { name: "Loading Delivery" })).toBeTruthy();
    for (const name of ["Order", "Customer", "Courier", "Rider", "Status", "Updated"]) expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByRole("tab", { name: /All active/ })).toBeTruthy();
  });
});

const detail = (overrides: Partial<OrderDetail>): OrderDetail => ({
  proofRejections: 0,
  deliveryPhotoFileId: null,
  deliveryPhotoRemovedAt: null,
  paidBy: null,
  codCollection: null,
  packedBy: null,
  id: 1042,
  createdAt: new Date("2026-10-20T00:00:00Z"),
  status: "paid",
  fulfillmentMethod: "delivery",
  paymentMethod: "gcash",
  lines: [{ product: "Halaya", size: "500g", quantity: 2, price: 50_000 }],
  subtotal: 100_000,
  deliveryFee: 15_000,
  total: 115_000,
  address: null,
  feedback: null,
  paymentProof: null,
  paymentLabel: "Paid",
  customer: { id: "c1", name: "Maria Santos" },
  ...overrides,
});

const FULFILMENT = ["Fulfilment"];

describe("Order detail COD flags", () => {
  it("lists which rules fired, with no score, and shows nothing when none did", () => {
    const { unmount } = render(<OrderDetailView order={detail({ paymentMethod: "cash-on-delivery" })} modules={FULFILMENT} codFlags={[{ rule: "first-order", label: "First order", reason: "No earlier Orders" }, { rule: "earlier-failed-delivery", label: "Earlier failed delivery", reason: "Failed before" }]} />);
    const card = screen.getByTestId("cod-flags");
    expect(card.textContent).toContain("First order");
    expect(card.textContent).toContain("Earlier failed delivery");
    expect(card.textContent).not.toMatch(/%|score|risk/i);
    unmount();
    render(<OrderDetailView order={detail({ paymentMethod: "cash-on-delivery" })} modules={FULFILMENT} />);
    expect(screen.queryByTestId("cod-flags")).toBeNull();
  });
});

describe("Order detail packing", () => {
  it("shows the packer's name and offers the packing slip to Fulfilment", () => {
    render(<OrderDetailView order={detail({ status: "preparing", packedBy: { id: "u1", name: "Liza B.", at: new Date("2026-10-21T01:00:00Z") } })} modules={FULFILMENT} />);
    expect(screen.getByText(/Packed by Liza B\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Print packing slip" })).toBeTruthy();
  });

  it("opens the slip PDF in a new tab, and says why when it cannot", async () => {
    const tab = { location: { href: "" }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(tab as never);
    URL.createObjectURL = vi.fn(() => "blob:slip");
    URL.revokeObjectURL = vi.fn();
    const fetchMock = vi.spyOn(globalThis, "fetch");
    fetchMock.mockResolvedValueOnce(Response.json({ reason: "Order was not found." }, { status: 404 }));
    render(<OrderDetailView order={detail({ status: "paid" })} modules={FULFILMENT} />);
    fireEvent.click(screen.getByRole("button", { name: "Print packing slip" }));
    expect(screen.getByRole("button", { name: "Preparing slip…" })).toBeTruthy();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Order was not found."));
    expect(tab.close).toHaveBeenCalled();
    expect(tab.location.href).toBe("");

    fetchMock.mockResolvedValueOnce(new Response(new Blob(["%PDF-"], { type: "application/pdf" })));
    fireEvent.click(screen.getByRole("button", { name: "Print packing slip" }));
    await waitFor(() => expect(tab.location.href).toBe("blob:slip"));
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/api\/orders\/\d+\/packing-slip$/));
    open.mockRestore();
    fetchMock.mockRestore();
  });
});
const MOVES = ["Pack order", "Mark as dispatched", "Mark as delivered"];

describe("the Fulfilment Module's moves on an Order's detail", () => {
  it("hides Failed delivery and Cancel order the moment Mark as delivered is confirmed, and brings them back with the reason on a refusal", async () => {
    let answer!: (result: Awaited<ReturnType<typeof deliverOrder>>) => void;
    vi.mocked(deliverOrder).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    render(<OrderDetailView order={detail({ status: "dispatched" })} modules={FULFILMENT} role="manager" />);
    expect(screen.getByRole("link", { name: "Failed delivery" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Mark as delivered" }));
    giveLink(screen.getByRole("alertdialog"));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Mark as delivered" }));

    await waitFor(() => expect(screen.queryByRole("link", { name: "Failed delivery" })).toBeNull());
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();

    const reason = "Only a dispatched Order can be delivered; it may have already changed. Refresh it before trying again.";
    await act(async () => answer({ ok: false, reason }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason));
    expect(screen.getByRole("link", { name: "Failed delivery" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeTruthy();
  });

  it("offers the next move for each status", () => {
    const cases: [Partial<OrderDetail>, string[]][] = [
      [{ status: "paid" }, ["Pack order"]],
      [{ status: "confirmed", paymentMethod: "cash-on-delivery", paymentLabel: "Unpaid" }, ["Pack order"]],
      [{ status: "preparing" }, ["Mark as dispatched"]],
      [{ status: "dispatched" }, ["Mark as delivered"]],
    ];
    for (const [overrides, expected] of cases) {
      const { unmount } = render(<OrderDetailView order={detail(overrides)} modules={FULFILMENT} />);
      expect(screen.getAllByRole("button").map((b) => b.textContent).filter((t) => t !== "Print packing slip" && t !== "Orders")).toEqual(expected);
      unmount();
    }
  });

  it("offers no move before an Order is ready to prepare, or once it is delivered or cancelled", () => {
    for (const overrides of [
      { status: "placed" },
      { status: "confirmed" },
      { status: "awaiting payment" },
      { status: "delivered" },
      { status: "cancelled", paymentLabel: "Cancelled" as const },
    ]) {
      const { unmount } = render(<OrderDetailView order={detail(overrides)} modules={FULFILMENT} />);
      expect(screen.queryAllByRole("button").filter((b) => b.textContent !== "Print packing slip" && b.textContent !== "Orders")).toHaveLength(0);
      unmount();
    }
  });

  it("moves the Order through the same dialog", async () => {
    vi.mocked(dispatchOrder).mockResolvedValue(moved(1042, "dispatched"));
    render(<OrderDetailView order={detail({ status: "preparing" })} modules={FULFILMENT} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark as dispatched" }));
    const dialog = screen.getByRole("alertdialog");
    const confirm = within(dialog).getByRole("button", { name: "Mark as dispatched" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("radio", { name: "Grab" }));
    fireEvent.change(within(dialog).getByLabelText("Booking share link"), { target: { value: "http://grab.test/1" } });
    expect(within(dialog).getByRole("alert").textContent).toContain("https://");
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Booking share link"), { target: { value: "https://grab.test/1" } });
    fireEvent.change(within(dialog).getByLabelText("Rider contact"), { target: { value: "0917 123 4567" } });
    // Still missing the rider's name and plate no.
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Rider name"), { target: { value: "Juan" } });
    fireEvent.change(within(dialog).getByLabelText("Plate no."), { target: { value: "ABC 123" } });
    fireEvent.change(within(dialog).getByLabelText("Customer receives it by"), { target: { value: ARRIVAL } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    // A Delivery dispatch emails the Customer, so it is never shown as done before the server confirms.
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Order #1042 dispatched."));
    expect(dispatchOrder).toHaveBeenCalledWith(1042, { courier: "Grab", trackingUrl: "https://grab.test/1", riderName: "Juan", riderPlate: "ABC 123", riderPhone: "09171234567", expectedDelivery: ARRIVAL });
  });

  it("says why when the server refuses a Delivery dispatch", async () => {
    vi.mocked(dispatchOrder).mockResolvedValue({ ok: false, reason: "Enter the booking's share link, starting with https://." });
    render(<OrderDetailView order={detail({ status: "preparing" })} modules={FULFILMENT} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark as dispatched" }));
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Lalamove" }));
    fireEvent.change(within(dialog).getByLabelText("Booking share link"), { target: { value: "https://x.test/1" } });
    fireEvent.change(within(dialog).getByLabelText("Rider name"), { target: { value: "Juan" } });
    fireEvent.change(within(dialog).getByLabelText("Rider contact"), { target: { value: "09171234567" } });
    fireEvent.change(within(dialog).getByLabelText("Plate no."), { target: { value: "ABC 123" } });
    fireEvent.change(within(dialog).getByLabelText("Customer receives it by"), { target: { value: ARRIVAL } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark as dispatched" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Enter the booking's share link, starting with https://."));
  });

  it("shows no moves to Staff without the Fulfilment Module", () => {
    for (const status of ["paid", "preparing", "dispatched"]) {
      for (const modules of [[], ["Orders"], ["Payments"], ["Orders", "Payments"]]) {
        const { unmount } = render(<OrderDetailView order={detail({ status })} modules={modules} />);
        for (const name of MOVES) expect(screen.queryByRole("button", { name })).toBeNull();
        unmount();
      }
    }
  });
});

describe("the Delivery photo on an Order's detail", () => {
  it("asks for the photo in the same dialog when delivering from the detail page", async () => {
    vi.mocked(deliverOrder).mockResolvedValue(moved(1042, "delivered"));
    render(<OrderDetailView order={detail({ status: "dispatched" })} modules={FULFILMENT} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark as delivered" }));
    const dialog = screen.getByRole("alertdialog");

    expect((within(dialog).getByRole("button", { name: "Mark as delivered" }) as HTMLButtonElement).disabled).toBe(true);
    giveLink(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark as delivered" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Order #1042 delivered."));
  });

  it("shows the photo on a delivered Order", () => {
    render(
      <OrderDetailView
        order={detail({ status: "delivered", deliveryPhotoFileId: "file-1" })}
        deliveryPhotoUrl="https://files.test/signed"
      />,
    );

    expect((screen.getByAltText("Delivery photo for Order #1042") as HTMLImageElement).src).toBe("https://files.test/signed");
    expect(screen.queryByText("No photo")).toBeNull();
  });

  it("says No photo on a legacy delivered Order", () => {
    render(<OrderDetailView order={detail({ status: "delivered", deliveryPhotoFileId: null })} />);

    expect(screen.getByRole("heading", { name: "Delivery photo" })).toBeTruthy();
    expect(screen.getByText("No photo")).toBeTruthy();
  });

  it("says the photo was removed, not No photo, once the retention job has removed it", () => {
    render(
      <OrderDetailView
        order={detail({ status: "received", deliveryPhotoFileId: null, deliveryPhotoRemovedAt: new Date("2026-10-30T00:00:00Z") })}
      />,
    );

    expect(screen.getByText("The Delivery photo was removed.")).toBeTruthy();
    expect(screen.queryByText("No photo")).toBeNull();
  });

  it("says the photo cannot be shown, not No photo, when it exists but cannot be reached", () => {
    render(<OrderDetailView order={detail({ status: "delivered", deliveryPhotoFileId: "file-1" })} deliveryPhotoUrl={null} />);

    expect(screen.queryByText("No photo")).toBeNull();
    expect(screen.getByText("The Delivery photo could not be loaded. Reload to try again.")).toBeTruthy();
  });

  it("shows nothing for an Order not yet delivered", () => {
    render(<OrderDetailView order={detail({ status: "dispatched" })} />);

    expect(screen.queryByRole("heading", { name: "Delivery photo" })).toBeNull();
  });

  it("also shows it once the Customer has marked the Order received", () => {
    render(<OrderDetailView order={detail({ status: "received" })} />);

    expect(screen.getByText("No photo")).toBeTruthy();
  });
});

describe("Order detail for a Deleted Customer", () => {
  it("tags the Customer without a profile link, and Staff can still move the Order forward", () => {
    render(<OrderDetailView order={detail({ status: "paid", customer: { id: "c1", name: "Deleted customer", deleted: true } })} modules={FULFILMENT} />);
    expect(screen.getByTestId("deleted-customer-tag").textContent).toBe("Deleted customer");
    expect(screen.queryByRole("link", { name: "Deleted customer" })).toBeNull();
    expect(screen.getByRole("button", { name: "Pack order" })).toBeTruthy();
  });
});

describe("Select mode on the Delivery board (owner's request, 2026-12-13)", () => {
  it("ticks an out-for-delivery card by clicking it, offers Mark delivered, and Done stops selecting", () => {
    board({ dispatched: [card({ id: 7, status: "dispatched", courier: { name: "Grab", trackingUrl: "https://share.grab.com/7", rider: null } })] });
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(within(cardFor(7)).getByRole("button", { name: "Select Order #7" }));
    expect(screen.getByRole("button", { name: "Mark 1 Order delivered" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("checkbox", { name: "Select all" })).toBeNull();
  });
});
