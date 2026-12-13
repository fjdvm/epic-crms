// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { cancelOrder, quoteDeliveryFee, rejectOrder, resendStatusEmail } from "@/features/orders/actions";
import { OrderDetailView } from "@/features/orders/order-detail";
import { OrderListView } from "@/features/orders/order-list";
import type { OrderDetail, OrderList, OrderRow } from "@/features/orders/orders";
import { TransactionsView } from "@/features/orders/payment-queue";
import { buildLedger, type LedgerView } from "@/features/orders/transactions-ledger";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/features/orders/actions", () => ({
 
  quoteDeliveryFee: vi.fn(),
  cancelOrder: vi.fn(),
  rejectOrder: vi.fn(),
  resendStatusEmail: vi.fn(),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

/** Every button except the Back navigation and the column sort headings, which are not actions. */
const NAV = new Set(["Orders", "Returns", "Tickets"]);
const isSortHeading = (b: HTMLElement) => /^Sort by |, sorted /.test(b.getAttribute("aria-label") ?? "");
/** A Sort or filter dropdown's button ("Payment: All"): it opens a list, it never acts on an Order. */
const isFilterMenu = (b: HTMLElement) => b.getAttribute("aria-haspopup") === "menu";
const actionButtons = () =>
  screen.queryAllByRole("button").filter((b) => !NAV.has(b.textContent ?? "") && !isSortHeading(b) && !isFilterMenu(b));


afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

const row = (overrides: Partial<OrderRow>): OrderRow => ({
  id: 1042,
  createdAt: new Date("2026-10-20T00:00:00Z"),
  customerId: "c1",
  customerName: "Maria Santos",
  lines: [{ product: "Halaya", quantity: 2 }],
  total: 115_000,
  status: "confirmed",
  paymentLabel: "Unpaid",
  ...overrides,
});

function list(rows: OrderRow[]) {
  const value: OrderList = {
    rows,
    counts: {
      all: 12,
      "cancel-requests": 1,
      "to-pay": 3,
      "to-ship": 4,
      "to-receive": 2,
      failed: 1,
      delivered: 0,
      completed: 1,
      cancelled: 1,
      returns: 2,
    },
    page: 1,
    pageSize: 25,
    totalPages: 1,
  };

  return render(<OrderListView list={value} params={{ tab: "all", page: 1 }} />);
}


/** Gives a cancel reason as Staff do (owner's request, 2026-12-13): a listed reason, or Other with the words as its note. */
function giveReason(scope: ReturnType<typeof within>, text: string) {
  const listed = ["Customer asked to cancel", "Wrong or incomplete address", "Courier problem", "Item damaged or out of stock", "Payment problem"];
  if (listed.includes(text)) { fireEvent.click(scope.getByRole("radio", { name: text })); return; }
  fireEvent.click(scope.getByRole("radio", { name: "Other" }));
  fireEvent.change(scope.getByLabelText(/Note/), { target: { value: text } });
}

describe("the Orders list", () => {
  it("has a tab per Order phase with its count, then Returns and All, in that order", () => {
    list([row({})]);

    const tabs = within(screen.getByRole("navigation", { name: "Order tabs" })).getAllByRole("link").map((l) => l.textContent);
    expect(tabs).toEqual(["To pay 3", "To ship 4", "To receive 2", "Delivered 0", "Completed 1", "Failed 1", "Cancelled 1", "Returns 2", "All 12"]);
    for (const old of ["Placed", "Awaiting payment", "Dispatched", "Returned"]) {
      expect(screen.queryByRole("link", { name: new RegExp(`^${old}`) })).toBeNull();
    }
  });

  it("offers Cancel requests as a filter beside the tabs, linked from the Dashboard", () => {
    list([row({})]);

    expect(screen.getByRole("link", { name: "Cancel requests 1" }).getAttribute("href")).toBe("/orders?tab=cancel-requests");
  });

  it("links each tab to its own address and marks the current one", () => {
    list([row({})]);

    expect(screen.getByRole("link", { name: "To pay 3" }).getAttribute("href")).toBe("/orders?tab=to-pay");
    expect(screen.getByRole("link", { name: "Returns 2" }).getAttribute("href")).toBe("/orders?tab=returns");
    expect(screen.getByRole("link", { name: "All 12" }).getAttribute("href")).toBe("/orders");
    expect(screen.getByRole("link", { name: "All 12" }).getAttribute("aria-current")).toBe("page");
  });

  it("shows each row's number, date, Customer, items, total, payment label and status", () => {
    list([row({})]);

    const link = screen.getByRole("link", { name: "#1042" });
    expect(link.getAttribute("href")).toBe("/orders/1042");

    const rowEl = link.closest("[data-order-row]") as HTMLElement;
    expect(within(rowEl).getByText("20 Oct 2026")).toBeTruthy();
    expect(within(rowEl).getByText("Maria Santos")).toBeTruthy();
    expect(within(rowEl).getByText("Halaya ×2")).toBeTruthy();
    expect(within(rowEl).getByText("₱1,150.00")).toBeTruthy();
    expect(within(rowEl).getByText("Unpaid")).toBeTruthy();
    expect(within(rowEl).getByText("To pay")).toBeTruthy();
  });

  it("badges an open unreachable failure on the row, and not damage in transit", () => {
    list([
      row({ id: 4, status: "dispatched", paymentLabel: "Paid", failedOpen: true, failedReason: "Recipient unreachable" }),
      row({ id: 3, status: "dispatched", paymentLabel: "Paid", failedOpen: true, failedReason: "Damaged in transit" }),
    ]);
    const rowFor = (id: number) => screen.getByRole("link", { name: `#${id}` }).closest("[data-order-row]") as HTMLElement;
    expect(within(rowFor(4)).getByText("Customer unreachable")).toBeTruthy();
    expect(within(rowFor(3)).queryByText("Customer unreachable")).toBeNull();
  });

  it("labels each Order with its phase, and To ship with its step", () => {
    list([
      row({ id: 5, status: "confirmed", paymentMethod: "cash-on-delivery" }),
      row({ id: 4, status: "dispatched", paymentLabel: "Paid", failedOpen: true }),
      row({ id: 3, status: "preparing", paymentLabel: "Paid" }),
      row({ id: 2, status: "cancelled", paymentLabel: "Cancelled" }),
      row({ id: 1, status: "awaiting payment", paymentLabel: "Unpaid", paymentMethod: "gcash" }),
      row({ id: 6, status: "received", paymentLabel: "Paid" }),
    ]);

    const rowFor = (id: number) => screen.getByRole("link", { name: `#${id}` }).closest("[data-order-row]") as HTMLElement;

    expect(within(rowFor(5)).getByText("To pack")).toBeTruthy();
    expect(within(rowFor(4)).getByText("Failed")).toBeTruthy();
    expect(within(rowFor(3)).getByText("Paid")).toBeTruthy();
    expect(within(rowFor(3)).getByText("Packed")).toBeTruthy();
    expect(within(rowFor(2)).getAllByText("Cancelled")).toHaveLength(2);
    expect(within(rowFor(1)).getByText("To pay")).toBeTruthy();
    expect(within(rowFor(6)).getByText("Completed")).toBeTruthy();
  });

  it("says so when a tab has no Orders", () => {
    list([]);

    expect(screen.getByText("No Orders here.")).toBeTruthy();
  });

  it("puts the search and filters above the tabs, as on Customers, even on an empty tab", () => {
    for (const rows of [[row({})], []]) {
      cleanup();
      list(rows);
      const search = screen.getByRole("search", { name: "Search and filter Orders" });
      const tabs = screen.getByRole("navigation", { name: "Order tabs" });
      expect(search.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(search).getByLabelText("Search Orders")).toBeTruthy();
    }
  });

  it("has no action buttons", () => {
    list([row({})]);

    expect(actionButtons()).toHaveLength(0);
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
  status: "confirmed",
  fulfillmentMethod: "delivery",
  paymentMethod: "gcash",
  lines: [{ product: "Halaya", size: "500g", quantity: 2, price: 50_000 }],
  subtotal: 100_000,
  deliveryFee: 15_000,
  total: 115_000,
  address: {
    label: "Home",
    street: "1 Rizal St",
    barangay: "Poblacion",
    city: "Makati",
    province: "Metro Manila",
    postalCode: "1210",
    country: "Philippines",
  },
  feedback: null,
  paymentProof: null,
  paymentLabel: "Unpaid",
  customer: { id: "c1", name: "Maria Santos" },
  ...overrides,
});

describe("an Order's detail", () => {
  it("a packed Order that Lalamove found no rider for says why it is back in To ship", () => {
    const booking = { id: "LL1", status: "EXPIRED", price: 10_500, shareLink: null, driver: null, bookedBy: "Ana", noRiderAt: "2026-12-06T03:00:00.000Z" };
    render(<OrderDetailView order={detail({ status: "preparing", paidBy: { id: "xendit", name: "Xendit", at: new Date("2026-12-05T03:00:00Z") }, lalamoveBooking: booking })} />);
    expect(screen.getByRole("note", { name: "No rider" }).textContent).toBe("Lalamove found no rider, so this Order is back in To ship. Book again or use a manual courier.");
    cleanup();
    render(<OrderDetailView order={detail({ status: "preparing", paidBy: { id: "xendit", name: "Xendit", at: new Date("2026-12-05T03:00:00Z") }, lalamoveBooking: { ...booking, status: "ON_GOING", noRiderAt: null } })} />);
    expect(screen.queryByRole("note", { name: "No rider" })).toBeNull();
  });

  it("shows no Senior/PWD customer type, ID review or discount line", () => {
    const { container } = render(<OrderDetailView role="manager" order={detail({ status: "placed", deliveryFee: null })} modules={["Orders"]} returns={[]} reservations={new Map()} />);
    expect(container.textContent).not.toMatch(/Senior|PWD|discount/i);
    expect(screen.queryByRole("note", { name: "Senior/PWD review first" })).toBeNull();
  });

  it("shows a ₱0 fee as free delivery on any subtotal, with no subtotal rule note", () => {
    render(<OrderDetailView order={detail({ subtotal: 100_000, deliveryFee: 0, total: 100_000 })} />);
    expect(screen.getAllByText("Free delivery").length).toBeGreaterThan(0);
    expect(screen.getByText("Free · ₱0.00")).toBeTruthy();
    expect(screen.queryByRole("note", { name: "Free delivery rule" })).toBeNull();
    expect(screen.queryByRole("note", { name: "Quote again" })).toBeNull();
    cleanup();
    render(<OrderDetailView order={detail({})} />);
    expect(screen.queryByText("Free · ₱0.00")).toBeNull();
  });

  it("shows the items, Delivery fee, total, address and a link to the Customer Profile", () => {
    render(<OrderDetailView order={detail({})} />);

    expect(screen.getByText("Halaya")).toBeTruthy();
    expect(screen.getByText("500g")).toBeTruthy();
    expect(screen.getByText("Delivery fee").nextElementSibling?.textContent).toBe("₱150.00");
    expect(screen.getByText("Total").nextElementSibling?.textContent).toBe("₱1,150.00");
    expect(screen.getByText(/1 Rizal St, Poblacion, Makati/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Maria Santos" }).getAttribute("href")).toBe("/customer-profiles/c1");
  });

  it("shows Country, Region, Province, City, Barangay and Street for an Order with a Region", () => {
    const base = detail({}).address!;
    render(<OrderDetailView order={detail({ address: { ...base, region: "NCR" } })} />);

    for (const [label, value] of [["Country", "Philippines"], ["Region", "NCR"], ["Province", "Metro Manila"], ["City", "Makati"], ["Barangay", "Poblacion"], ["Street", "1 Rizal St"]]) {
      expect(screen.getByText(label).nextElementSibling?.textContent).toBe(value);
    }
  });

  it("shows an older Order's address as the original plain text", () => {
    render(<OrderDetailView order={detail({})} />);

    expect(screen.queryByLabelText("Structured delivery address")).toBeNull();
    expect(screen.getByText("1 Rizal St, Poblacion, Makati, Metro Manila 1210, Philippines")).toBeTruthy();
  });

  it("shows the fee as pending for a Delivery Order not yet quoted", () => {
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null, total: 100_000 })} />);

    expect(screen.getByText("Delivery fee").nextElementSibling?.textContent).toBe("Pending");
  });

  it("shows the payment method, amount and who verified the payment", () => {
    render(
      <OrderDetailView
        order={detail({
          status: "paid",
          paymentLabel: "Paid",
          paidBy: { id: "s1", name: "Bernice", at: new Date("2026-10-20T08:00:00Z") },
        })}
      />,
    );

    expect(screen.getByText("Method").nextElementSibling?.textContent).toBe("GCash");
    expect(screen.getByText("Amount").nextElementSibling?.textContent).toBe("₱1,150.00");
    expect(screen.getByText("Verified by").nextElementSibling?.textContent).toContain("Bernice");
  });

  it("shows Payment collected with the amount and time once a COD Order's cash was recorded", () => {
    render(<OrderDetailView order={detail({ status: "delivered", paymentMethod: "cash-on-delivery", codCollection: { amountInCentavos: 115_000, at: new Date("2026-10-21T08:00:00Z"), byName: "Ana" } })} />);
    expect(screen.getByText("Payment collected").nextElementSibling?.textContent).toContain("₱1,150.00");
  });

  it("marks every progress step done for a Delivered Order inside its Return window", () => {
    render(<OrderDetailView order={detail({ status: "delivered", completedAt: new Date(Date.now() - 2 * 3600e3), windowExtended: false })} />);

    const steps = within(screen.getByRole("list", { name: "Order progress" })).getAllByRole("listitem");
    expect(steps.map((li) => li.getAttribute("data-done"))).toEqual(["true", "true", "true", "true"]);
    expect(steps.some((li) => li.getAttribute("aria-current"))).toBe(false);
    expect(steps.map((li) => li.textContent)).toEqual(["To pay", "To ship", "To receive", "Delivered"]);
  });

  it("reads Completed on the last step once the Return window closes or the Customer marks it received", () => {
    const closed = render(<OrderDetailView order={detail({ status: "delivered", completedAt: new Date(Date.now() - 36 * 3600e3), windowExtended: false })} />);
    const last = () => within(screen.getByRole("list", { name: "Order progress" })).getAllByRole("listitem").at(-1)?.textContent;
    expect(last()).toBe("Completed");
    closed.unmount();
    const extended = render(<OrderDetailView order={detail({ status: "delivered", completedAt: new Date(Date.now() - 36 * 3600e3), windowExtended: true })} />);
    expect(last()).toBe("Delivered");
    extended.unmount();
    render(<OrderDetailView order={detail({ status: "received", completedAt: new Date() })} />);
    expect(last()).toBe("Completed");
  });

  it("shows no Payment collected row before the cash is recorded", () => {
    render(<OrderDetailView order={detail({ status: "dispatched", paymentMethod: "cash-on-delivery" })} />);
    expect(screen.queryByText("Payment collected")).toBeNull();
  });

  it("shows no Verified by row before the payment is checked", () => {
    render(<OrderDetailView order={detail({ status: "awaiting payment" })} />);

    expect(screen.queryByText("Verified by")).toBeNull();
  });

  const current = () => within(screen.getByRole("list", { name: "Order progress" })).getAllByRole("listitem").find((li) => li.getAttribute("aria-current") === "step")?.textContent;

  it("shows the progress in the four phases, with To ship's step under it", () => {
    render(<OrderDetailView order={detail({ status: "paid" })} />);

    const steps = screen.getByRole("list", { name: "Order progress" });
    const names = within(steps).getAllByRole("listitem").map((li) => li.textContent);

    expect(names).toEqual(["To pay", "To shipTo pack", "To receive", "Completed"]);
    expect(current()).toBe("To shipTo pack");
    expect(within(steps).getByText("To pay").closest("li")?.getAttribute("data-done")).toBe("true");
    expect(within(steps).getByText("To receive").closest("li")?.getAttribute("data-done")).toBe("false");
    expect(screen.getByText("Status: Paid")).toBeTruthy();
  });

  it("keeps a GCash, Maya or bank Order on To pay until it is paid", () => {
    for (const paymentMethod of ["gcash", "maya", "bank-transfer"]) {
      const view = render(<OrderDetailView order={detail({ paymentMethod, status: "awaiting payment" })} />);
      expect(current()).toBe("To pay");
      view.unmount();
    }
  });

  it("keeps a Cash on Delivery Order on To pay until Staff confirm it, then To ship", () => {
    const placed = render(<OrderDetailView order={detail({ paymentMethod: "cash-on-delivery", status: "placed" })} />);
    expect(current()).toBe("To pay");
    placed.unmount();
    render(<OrderDetailView order={detail({ paymentMethod: "cash-on-delivery", status: "confirmed" })} />);
    expect(current()).toBe("To shipTo pack");
  });

  it("shows a failed delivery as Failed, on To receive, with a banner", () => {
    render(<OrderDetailView order={detail({ status: "dispatched", paymentLabel: "Paid", failedOpen: true })} />);

    expect(current()).toBe("To receive");
    expect(screen.getByRole("note").textContent).toMatch(/^Failed: a delivery attempt failed/);
    expect(screen.getAllByText("Failed").length).toBeGreaterThan(0);
  });

  it("badges an open unreachable failure in the header, and not damage in transit", () => {
    const first = render(<OrderDetailView order={detail({ status: "dispatched", paymentLabel: "Paid", failedOpen: true, failedReason: "Recipient unreachable" })} />);
    expect(screen.getByText("Customer unreachable")).toBeTruthy();
    first.unmount();
    render(<OrderDetailView order={detail({ status: "dispatched", paymentLabel: "Paid", failedOpen: true, failedReason: "Damaged in transit" })} />);
    expect(screen.queryByText("Customer unreachable")).toBeNull();
  });

  it("shows a cancelled Order as cancelled instead of a progress", () => {
    render(<OrderDetailView order={detail({ status: "cancelled", paymentLabel: "Cancelled" })} />);

    expect(screen.queryByRole("list", { name: "Order progress" })).toBeNull();
    expect(screen.getByRole("note").textContent).toBe("This Order was cancelled.");
  });

  it("has no Orders actions for Staff without the Orders Module", () => {
    for (const status of ["placed", "confirmed", "awaiting payment", "preparing"]) {
      for (const modules of [[], ["Fulfilment"]]) {
        const { unmount } = render(<OrderDetailView order={detail({ status, deliveryFee: null })} modules={modules} />);
        for (const name of ["Cancel order", "Confirm", "Confirm order"]) {
          expect(screen.queryByRole("button", { name })).toBeNull();
        }
        unmount();
      }
    }
  });
});

describe("an Order's detail layout", () => {
  const column = (name: string) => screen.getByRole("region", { name });
  const headings = (name: string) => within(column(name)).queryAllByRole("heading", { level: 2 }).map((h) => h.textContent);

  it("splits the cards into two columns that each scroll on their own", () => {
    render(<OrderDetailView role="staff" order={detail({ status: "delivered", packedBy: { id: "s1", name: "Ana", at: new Date("2026-10-21T00:00:00Z") } })} modules={["Orders", "Returns"]} returns={[]} />);

    expect(headings("Order")).toEqual(["Items", "Payment", "Returns"]);
    expect(screen.queryByRole("region", { name: "Payment" })).toBeNull();
    expect(headings("Customer and delivery")).toEqual(["Customer", "Delivery address", "Packing", "Delivery photo"]);
    for (const name of ["Order", "Customer and delivery"]) {
      expect(column(name).className).toContain("overflow-y-auto");
      expect(column(name).tabIndex).toBe(0);
    }
  });

  it("keeps Order status above the columns, and fills the third column on a cancelled Order", () => {
    render(<OrderDetailView order={detail({ status: "cancelled" })} />);

    expect(screen.getByRole("heading", { name: "Order status" }).closest('[role="region"], section[aria-label]')).toBeNull();
    expect(headings("Customer and delivery")).toEqual(["Customer", "Delivery address"]);
  });
});

const ORDERS = ["Orders"];

/** A Server Action the test settles by hand, so what shows while it runs can be checked. */
function deferred<T>() {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (settle = resolve));
  return { promise, settle };
}

const confirmed = (id: number, deliveryFeeInCentavos: number | null = null) =>
  ({ ok: true as const, order: { id, status: "confirmed", deliveryFeeInCentavos } });

describe("the Orders Module's actions on an Order's detail", () => {
  // Rejecting or cancelling at once is the Manager's view; Staff send a request instead (owner's decision, 2026-12-04, tests below).
  it("offers a placed Delivery Order Confirm and Reject, but no plain cancel", () => {
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null })} modules={ORDERS} role="manager" />);

    expect(screen.getByRole("button", { name: "Confirm" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reject" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Confirm order" })).toBeNull();
  });

  it("Reject needs a reason and sends it", async () => {
    vi.mocked(rejectOrder).mockResolvedValue({ ok: true, order: { id: 1042, status: "cancelled", deliveryFeeInCentavos: null } });
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null })} modules={ORDERS} role="manager" />);

    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = screen.getByRole("alertdialog", { name: "Reject Order #1042?" });
    const submit = within(dialog).getByRole("button", { name: "Reject order" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    giveReason(within(dialog), "We cannot deliver there");
    fireEvent.click(submit);
    await waitFor(() => expect(rejectOrder).toHaveBeenCalledWith(1042, "Other: We cannot deliver there", false));
  });

  it("shows the Order's details in the Confirm dialog", () => {
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const dialog = screen.getByRole("alertdialog", { name: "Confirm Order #1042?" });
    expect(within(dialog).getByLabelText("Order details")).toBeTruthy();
    expect(within(dialog).getByLabelText(/Delivery fee to charge/)).toBeTruthy();
  });

  it("offers cancel up to preparing, and nothing to confirm once past placed", () => {
    for (const status of ["confirmed", "awaiting payment", "paid", "preparing"]) {
      const { unmount } = render(<OrderDetailView order={detail({ status })} modules={ORDERS} role="manager" />);
      expect(actionButtons().map((b) => b.textContent)).toEqual(["Cancel order"]);
      unmount();
    }
  });

  it("never offers cancel once dispatched, and says so plainly", () => {
    render(<OrderDetailView order={detail({ status: "dispatched" })} modules={ORDERS} role="manager" />);

    expect(actionButtons()).toHaveLength(0);
    expect(screen.getByText("A dispatched Order cannot be cancelled.")).toBeTruthy();
  });

  it("a dispatched delivery offers Failed delivery, never Cancel order (2026-12-13); a pickup keeps Cancel order", () => {
    const { unmount } = render(<OrderDetailView role="manager" order={detail({ status: "dispatched", fulfillmentMethod: "delivery" })} modules={["Orders", "Fulfilment"]} />);
    expect(screen.getByRole("link", { name: "Failed delivery" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Cancel order/ })).toBeNull();
    expect(screen.queryByText("A dispatched Order cannot be cancelled.")).toBeNull();
    unmount();

    render(<OrderDetailView role="manager" order={detail({ status: "dispatched", fulfillmentMethod: "pickup" })} modules={["Orders", "Fulfilment"]} />);
    expect(screen.getByRole("button", { name: /Cancel order/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Failed delivery" })).toBeNull();
  });

  it("offers nothing on a delivered or cancelled Order", () => {
    for (const status of ["delivered", "cancelled"]) {
      const { unmount } = render(<OrderDetailView order={detail({ status })} modules={ORDERS} role="manager" />);
      expect(actionButtons()).toHaveLength(0);
      unmount();
    }
  });

  it("asks before cancelling, as in the Figma dialog, and sends nothing if Staff keep the Order", () => {
    render(<OrderDetailView order={detail({ status: "paid" })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));

    const dialog = screen.getByRole("alertdialog", { name: "Cancel Order #1042?" });
    expect(within(dialog).getByText("This cannot be undone.")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Keep order" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(cancelOrder).not.toHaveBeenCalled();
  });

  it("asks why before cancelling: the reason is required, and the Customer is shown it", () => {
    render(<OrderDetailView order={detail({ status: "confirmed" })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    const dialog = screen.getByRole("alertdialog");
    const confirm = within(dialog).getByRole("button", { name: "Cancel order" }) as HTMLButtonElement;
    expect(within(dialog).getByText(/The Customer sees the reason and note/)).toBeTruthy();
    expect(confirm.disabled).toBe(true);
    giveReason(within(dialog), "   ");
    expect(confirm.disabled).toBe(true);
    giveReason(within(dialog), "Customer unreachable");
    expect(confirm.disabled).toBe(false);
  });

  it("shows a spinner at once while cancelling, and the result only once the server confirms", async () => {
    const pending = deferred<Awaited<ReturnType<typeof cancelOrder>>>();
    vi.mocked(cancelOrder).mockReturnValue(pending.promise);
    render(<OrderDetailView order={detail({ status: "confirmed" })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    giveReason(within(screen.getByRole("alertdialog")), "Customer asked to cancel");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel order" }));

    // Synchronously after the click: the spinner, and nothing shown as done yet.
    const busy = within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancelling…" });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(busy.querySelector("svg.animate-spin")).toBeTruthy();
    expect(cancelOrder).toHaveBeenCalledWith(1042, "Customer asked to cancel", false);
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();

    await act(async () => pending.settle({ ok: true, order: { id: 1042, status: "cancelled", deliveryFeeInCentavos: 15_000 } }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(toast.success).toHaveBeenCalledWith("Order #1042 cancelled.");
    expect(refresh).toHaveBeenCalled();
  });

  it("shows a refusal's reason and does not show the Order as changed", async () => {
    vi.mocked(cancelOrder).mockResolvedValue({ ok: false, reason: "Order already changed; refresh it before trying again." });
    render(<OrderDetailView order={detail({ status: "confirmed" })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    giveReason(within(screen.getByRole("alertdialog")), "Customer asked to cancel");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel order" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Order already changed; refresh it before trying again."));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByText("Status: Confirmed")).toBeTruthy();
    // The page catches up with what the server really holds.
    expect(refresh).toHaveBeenCalled();
  });

  it("tells Staff when the action could not be reached at all", async () => {
    vi.mocked(cancelOrder).mockRejectedValue(new Error("offline"));
    render(<OrderDetailView order={detail({ status: "confirmed" })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    giveReason(within(screen.getByRole("alertdialog")), "Customer asked to cancel");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel order" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("CREOMS could not save that. Try again in a moment."));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("locks the fee at ₱0 and shows Free delivery for a qualifying Order, with the total before confirming", async () => {
    vi.mocked(quoteDeliveryFee).mockResolvedValue(confirmed(1042, 0));
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null, total: 100_000, freeDelivery: { qualifies: true, thresholdInCentavos: 50_000 } })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm free delivery" }));

    const dialog = screen.getByRole("alertdialog", { name: "Confirm Order #1042?" });
    const fee = within(dialog).getByLabelText(/Delivery fee to charge/) as HTMLInputElement;
    expect(fee.value).toBe("0.00");
    expect(fee.disabled).toBe(true);
    expect(within(dialog).getByText(/Free delivery · the fee is locked/)).toBeTruthy();
    const total = within(dialog).getByRole("group", { name: "Order total" });
    expect(total.textContent).toContain("= Total₱1,000.00");
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm order" }));
    expect(quoteDeliveryFee).toHaveBeenCalledWith(1042, 0, 100_000, undefined, undefined);
  });

  it("locks the fee to the live Lalamove quote the Customer saw at checkout", async () => {
    vi.mocked(quoteDeliveryFee).mockResolvedValue(confirmed(1042, 9_350));
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null, total: 100_000, lalamoveQuote: 9_350, freeDelivery: { qualifies: false, thresholdInCentavos: 200_000 } })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const dialog = screen.getByRole("alertdialog", { name: "Confirm Order #1042?" });
    const fee = within(dialog).getByLabelText(/Delivery fee to charge/) as HTMLInputElement;
    expect(fee.value).toBe("93.50");
    expect(fee.disabled).toBe(true);
    expect(within(dialog).getByTestId("lalamove-quote").textContent).toContain("₱93.50");
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm order" }));
    expect(quoteDeliveryFee).toHaveBeenCalledWith(1042, 9_350, expect.any(Number), undefined, undefined);
  });

  it("keeps the fee editable for a Delivery Order that does not qualify", () => {
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null, total: 100_000, freeDelivery: { qualifies: false, thresholdInCentavos: 200_000 } })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const dialog = screen.getByRole("alertdialog", { name: "Confirm Order #1042?" });
    const fee = within(dialog).getByLabelText(/Delivery fee to charge/) as HTMLInputElement;
    expect(fee.disabled).toBe(false);
    fireEvent.change(fee, { target: { value: "150" } });
    expect(within(dialog).getByRole("group", { name: "Order total" }).textContent).toContain("= Total₱1,150.00");
  });

  it("shows the Order page's loading state at once", async () => {
    const { default: Loading } = await import("@/app/(app)/orders/[id]/loading");
    render(<Loading />);
    expect(screen.getByRole("status", { name: "Loading Order" })).toBeTruthy();
    // The skeleton has the page's two columns: the Order on the left, the Customer and delivery on the right.
    const columns = screen.getAllByTestId("loading-column").map((c) => within(c).queryAllByRole("heading", { level: 2 }).map((h) => h.textContent));
    expect(columns).toEqual([["Items", "Payment"], ["Customer", "Delivery address"]]);
  });

  it("shows no courier estimate fields; only the fee to charge", () => {
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null, total: 100_000 })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const dialog = screen.getByRole("alertdialog", { name: "Confirm Order #1042?" });
    expect(within(dialog).queryByLabelText("Lalamove estimate")).toBeNull();
    expect(within(dialog).queryByLabelText("Grab estimate")).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/Delivery fee to charge/), { target: { value: "190" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm order" }));
    expect(quoteDeliveryFee).toHaveBeenCalledWith(1042, 19_000, 119_000, undefined, undefined);
  });

  it("lists only the Payment accounts for the Customer's method and sends the one chosen", () => {
    const order = { ...detail({ status: "placed", deliveryFee: null, total: 100_000 }), paymentAccounts: [{ id: "acc-1", label: "Shop GCash", accountName: "Bren R.", maskedNumber: "•••••••4321" }] };
    render(<OrderDetailView order={order} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const dialog = screen.getByRole("alertdialog", { name: "Confirm Order #1042?" });
    expect(within(dialog).getByRole("combobox", { name: "Payment account" })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/Delivery fee to charge/), { target: { value: "190" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm order" }));
    expect(quoteDeliveryFee).toHaveBeenCalledWith(1042, 19_000, 119_000, undefined, "acc-1");
  });

  it("quotes a Delivery fee in pesos, sends centavos, and confirms once the server does", async () => {
    const pending = deferred<Awaited<ReturnType<typeof quoteDeliveryFee>>>();
    vi.mocked(quoteDeliveryFee).mockReturnValue(pending.promise);
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null, total: 100_000 })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    const dialog = screen.getByRole("alertdialog", { name: "Confirm Order #1042?" });
    const submit = within(dialog).getByRole("button", { name: "Confirm order" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText(/Delivery fee/), { target: { value: "150.50" } });
    expect(within(dialog).getByText("= Total").nextElementSibling?.textContent).toBe("₱1,150.50");
    fireEvent.click(submit);

    expect(quoteDeliveryFee).toHaveBeenCalledWith(1042, 15_050, 115_050, undefined, undefined);
    expect(within(dialog).getByRole("button", { name: "Confirming…" }).getAttribute("aria-busy")).toBe("true");
    expect(toast.success).not.toHaveBeenCalled();

    await act(async () => pending.settle(confirmed(1042, 15_050)));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(toast.success).toHaveBeenCalledWith("Order #1042 confirmed with a ₱150.50 Delivery fee.");
  });

  it("sends subtotal plus the Delivery fee as the total when quoting", () => {
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null, total: 100_000 })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const dialog = screen.getByRole("alertdialog");
    fireEvent.change(within(dialog).getByLabelText(/Delivery fee/), { target: { value: "0" } });
    expect(within(dialog).getByText("= Total").nextElementSibling?.textContent).toBe("₱1,000.00");
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm order" }));
    expect(quoteDeliveryFee).toHaveBeenCalledWith(1042, 0, 100_000, undefined, undefined);
  });

  it("will not send a fee that is not an amount in pesos", () => {
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const dialog = screen.getByRole("alertdialog");

    // A number field: letters and symbols never get in, so what is left is empty (or the dot that starts ".50").
    expect((within(dialog).getByLabelText(/Delivery fee/) as HTMLInputElement).inputMode).toBe("decimal");
    for (const value of ["", ".", "abc", "-", "e"]) {
      fireEvent.change(within(dialog).getByLabelText(/Delivery fee/), { target: { value } });
      expect((within(dialog).getByLabelText(/Delivery fee/) as HTMLInputElement).value).toBe(value === "." ? "." : "");
      expect((within(dialog).getByRole("button", { name: "Confirm order" }) as HTMLButtonElement).disabled).toBe(true);
    }
    fireEvent.change(within(dialog).getByLabelText(/Delivery fee/), { target: { value: "1.234" } });
    expect((within(dialog).getByLabelText(/Delivery fee/) as HTMLInputElement).value).toBe("1.23");
    expect(quoteDeliveryFee).not.toHaveBeenCalled();
  });

  it("shows a refused quote's reason and keeps the fee pending", async () => {
    vi.mocked(quoteDeliveryFee).mockResolvedValue({ ok: false, reason: "Storefront refused the change." });
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null })} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const dialog = screen.getByRole("alertdialog");
    fireEvent.change(within(dialog).getByLabelText(/Delivery fee/), { target: { value: "150" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm order" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Storefront refused the change."));
    expect(screen.getAllByText("Delivery fee")[0].nextElementSibling?.textContent).toBe("Pending");
    expect(toast.success).not.toHaveBeenCalled();
  });

  // Owner's decision, 2026-12-04: Staff never reject or cancel an Order themselves; they ask a Manager with a reason.
  it("Staff see Request approval instead of Reject, and their reason goes to a Manager", async () => {
    vi.mocked(rejectOrder).mockResolvedValue({ ok: false, reason: "Waiting for approval", approvalId: "a1", status: "waiting-manager" } as never);
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null })} modules={ORDERS} role="staff" />);
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Request approval to reject…" }));
    const dialog = screen.getByRole("alertdialog", { name: "Ask a Manager to reject Order #1042?" });
    const submit = within(dialog).getByRole("button", { name: "Send request" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    giveReason(within(dialog), "We cannot deliver there");
    fireEvent.click(submit);
    await waitFor(() => expect(rejectOrder).toHaveBeenCalledWith(1042, "Other: We cannot deliver there", false));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Sent to a Manager. The Order is rejected once they approve."));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("Staff see Request approval instead of Cancel order on an unpaid Order", async () => {
    vi.mocked(cancelOrder).mockResolvedValue({ ok: false, reason: "Waiting for approval", approvalId: "a1", status: "waiting-manager" } as never);
    render(<OrderDetailView order={detail({ status: "confirmed" })} modules={ORDERS} role="staff" />);
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Request approval to cancel…" }));
    const dialog = screen.getByRole("alertdialog", { name: "Ask a Manager to cancel Order #1042?" });
    giveReason(within(dialog), "Customer asked to cancel");
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(cancelOrder).toHaveBeenCalledWith(1042, "Customer asked to cancel", false));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Sent to a Manager. The Order is cancelled once they approve."));
  });

  it("shows Staff why a request could not be sent", async () => {
    vi.mocked(rejectOrder).mockResolvedValue({ ok: false, reason: "A Manager is already reviewing a request to cancel this Order." });
    render(<OrderDetailView order={detail({ status: "placed", deliveryFee: null })} modules={ORDERS} role="staff" />);
    fireEvent.click(screen.getByRole("button", { name: "Request approval to reject…" }));
    const dialog = screen.getByRole("alertdialog", { name: "Ask a Manager to reject Order #1042?" });
    giveReason(within(dialog), "Out of stock");
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("A Manager is already reviewing a request to cancel this Order."));
    expect(toast.success).not.toHaveBeenCalled();
  });

});

const PAYMENTS = ["Payments"];

const paid = { id: "txn_1", type: "PAYMENT", status: "SUCCESSFUL", amountInCentavos: 119_700, channelCode: "PH_GCASH", channelCategory: "EWALLET",
  referenceId: "order-1046", createdAt: new Date("2026-10-19T12:52:00Z") };
const ledgerOf = (entries: LedgerView["entries"]): LedgerView => ({ entries, period: "30-days", xendit: { balanceInCentavos: 0, testMode: true, truncated: false, syncedAt: new Date("2026-11-30T08:00:00Z"), syncedByName: "Mario Cruz", linesSyncedAt: new Date("2026-11-30T08:00:00Z") }, xenditStale: false, canSync: false, codRead: true });

describe("the Transactions page after manual proofs were retired (#826)", () => {
  it("has the tabs All, Payment, Payout, Refund and Others: no proof or work tabs", () => {
    render(<TransactionsView ledger={ledgerOf(buildLedger([paid], []))} />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent?.replace(/\d+$/, "").trim())).toEqual(["All", "Payment", "Payout", "Refund", "Others"]);
    for (const gone of ["For verification", "Anomalies", "Manager review", "Rejected", "COD to collect", "Paid"]) {
      expect(screen.queryByRole("tab", { name: new RegExp(`^${gone}`) })).toBeNull();
    }
  });

  it("lists Cash on Delivery still out with couriers as a Pending payment that opens its own transaction page, and offers no way to mark it paid", () => {
    const entries = buildLedger(null, [], null, [{ orderId: 2001, createdAt: new Date("2026-10-19T10:00:00Z"), amount: 50_000 }]);
    render(<TransactionsView ledger={ledgerOf(entries)} initialTab="payment" toCollect={50_000} />);
    const rows = [...document.querySelectorAll("[data-ledger-row]")];
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringMatching(/Pending.*₱500\.00.*Cash on delivery.*order-2001/)]);
    expect(screen.getByRole("link", { name: "order-2001" }).getAttribute("href")).toBe("/transactions/cod-to-collect-2001");
    for (const name of ["Review", "Mark paid", "Reject receipt", "Approve anyway", "Request approval…"]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("lets the table use the full width, without the side cards on how a payment is confirmed", () => {
    render(<TransactionsView />);
    expect(screen.queryByText("How a payment is confirmed")).toBeNull();
    expect(screen.queryByText(/manual payment proofs are retired/)).toBeNull();
  });
});

describe("an Order's payment for a Payments holder", () => {
  it("offers no payment actions: Xendit marks online Orders paid", () => {
    for (const status of ["awaiting payment", "confirmed", "paid"]) {
      const view = render(<OrderDetailView order={detail({ status })} modules={PAYMENTS} />);
      expect(actionButtons()).toHaveLength(0);
      view.unmount();
    }
  });

  it("shows who marked an Order paid and when", () => {
    render(
      <OrderDetailView
        order={detail({ status: "paid", paymentLabel: "Paid", paidBy: { id: "s1", name: "Bernice", at: new Date("2026-10-20T08:00:00Z") } })}
        modules={PAYMENTS}
      />,
    );

    expect(screen.getByText("Verified by").nextElementSibling?.textContent).toBe("Bernice · 20 Oct 2026");
  });
});

describe("Returns-only Order detail access", () => {
  it("shows Order context and a Returns back link without Orders, Payments or Fulfilment actions", () => {
    for (const status of ["placed", "confirmed", "awaiting payment", "paid", "preparing", "dispatched", "delivered"]) {
      const view = render(<OrderDetailView order={detail({ status })} modules={["Returns"]} />);
      expect(screen.getByRole("heading", { name: "Order #1042" })).toBeTruthy();
      expect(screen.getByRole("link", { name: "Back to Refund requests" })).toBeTruthy();
      expect(actionButtons()).toHaveLength(0);
      view.unmount();
    }
  });
});


describe("received Orders", () => {
  it("shows completed progress and paid status without allowing another Staff move", () => {
    render(<OrderDetailView order={detail({ status: "received", paymentLabel: "Paid" })} modules={["Orders", "Payments", "Fulfilment"]} />);
    const progress = screen.getByRole("list", { name: "Order progress" });
    expect(within(progress).getAllByRole("listitem").every(item => item.getAttribute("data-done") === "true")).toBe(true);
    expect(within(progress).queryAllByRole("listitem").some(item => item.getAttribute("aria-current") === "step")).toBe(false);
    expect(screen.getByText("Status: Received")).toBeTruthy();
    expect(actionButtons()).toHaveLength(0);
  });
});

describe("Email not sent notice", () => {
  const failed = (...extra: { kind: string; occurrence?: string | null; reason: string }[]) =>
    detail({ emailFailures: [{ kind: "confirmation", occurrence: null, reason: "mailbox full" }, ...extra.map((e) => ({ occurrence: null, ...e }))] as never });
  const ORDERS = ["Orders"];

  it("shows only on a failed outcome, with the reason", () => {
    render(<OrderDetailView order={detail({})} modules={ORDERS} role="staff" />);
    expect(screen.queryByTestId("email-not-sent")).toBeNull();
    cleanup();
    render(<OrderDetailView order={failed()} modules={ORDERS} role="staff" />);
    expect(within(screen.getByTestId("email-not-sent")).getByText(/mailbox full/)).toBeTruthy();
  });

  it("confirms first, then resends and reports success", async () => {
    vi.mocked(resendStatusEmail).mockResolvedValue({ ok: true });
    render(<OrderDetailView order={failed()} modules={ORDERS} role="manager" />);
    fireEvent.click(screen.getByRole("button", { name: "Resend confirmation email" }));
    expect(resendStatusEmail).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Resend email" }));
    await waitFor(() => expect(resendStatusEmail).toHaveBeenCalledWith(1042, "confirmation", null));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Confirmation email sent."));
  });

  it("says why when the server refuses", async () => {
    vi.mocked(resendStatusEmail).mockResolvedValue({ ok: false, reason: "Resend is not available right now." });
    render(<OrderDetailView order={failed()} modules={ORDERS} role="staff" />);
    fireEvent.click(screen.getByRole("button", { name: "Resend confirmation email" }));
    fireEvent.click(await screen.findByRole("button", { name: "Resend email" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Resend is not available right now."));
  });

  it("shows each failed email with its own Resend, passing the occurrence", async () => {
    vi.mocked(resendStatusEmail).mockResolvedValue({ ok: true });
    const order = detail({ emailFailures: [
      { kind: "payment-rejected", occurrence: "1", reason: "first bounce" }, { kind: "payment-rejected", occurrence: "2", reason: "second bounce" },
    ] as never });
    render(<OrderDetailView order={order} modules={["Payments"]} role="staff" />);
    expect(screen.getByText(/first bounce/)).toBeTruthy();
    expect(screen.getByText(/second bounce/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Resend payment rejected email" })[1]);
    fireEvent.click(await screen.findByRole("button", { name: "Resend email" }));
    await waitFor(() => expect(resendStatusEmail).toHaveBeenCalledWith(1042, "payment-rejected", "2"));
  });

  it("shows an email only to people holding its owning Module", () => {
    render(<OrderDetailView order={failed({ kind: "dispatched", reason: "bounced" })} modules={ORDERS} role="staff" />);
    expect(screen.getByRole("button", { name: "Resend confirmation email" })).toBeTruthy();
    expect(screen.queryByText(/bounced/)).toBeNull();
    cleanup();
    render(<OrderDetailView order={failed({ kind: "dispatched", reason: "bounced" })} modules={["Orders", "Fulfilment"]} role="staff" />);
    expect(screen.getByRole("button", { name: "Resend Out for delivery email" })).toBeTruthy();
  });

  it("is read-only for an unknown Role", () => {
    render(<OrderDetailView order={failed()} modules={ORDERS} role={null} />);
    expect(screen.getByTestId("email-not-sent")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Resend confirmation email" })).toBeNull();
  });
});
