// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CustomerProfileView } from "@/features/customer-profiles/customer-profile";
import type { CustomerProfile } from "@/features/customer-profiles/profile";
import { OrderDetailView } from "@/features/orders/order-detail";
import type { OrderDetail } from "@/features/orders/orders";
import type { ReturnRow } from "@/features/returns/returns";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), back: vi.fn(), push: vi.fn() }) }));
vi.mock("@/features/orders/actions", () => ({
  quoteDeliveryFee: vi.fn(),
  cancelOrder: vi.fn(),
  cancelPaymentOrder: vi.fn(),
  markPaid: vi.fn(),
  startPreparing: vi.fn(),
  dispatchOrder: vi.fn(),
  deliverOrder: vi.fn(),
}));

afterEach(cleanup);

const ret = (overrides: Partial<ReturnRow>): ReturnRow => ({
  preferredResolution: "refund", finalResolution: null,
  id: 15,
  number: "RMA-15",
  orderId: 1042,
  customer: { id: "c1", name: "Maria Santos" },
  status: "requested",
  requestedAt: new Date("2026-10-20T00:00:00Z"),
  amount: 21_900,
  items: [{ orderLineId: 1, product: "Smooth tub", size: "250g", quantity: 2, price: 10_950 }],
  ...overrides,
});

const RETURNS = ["Returns"];

const detail = (overrides: Partial<OrderDetail> = {}): OrderDetail => ({
  proofRejections: 0,
  deliveryPhotoFileId: null,
  deliveryPhotoRemovedAt: null,
  paidBy: null,
  codCollection: null,
  packedBy: null,
  id: 1042,
  createdAt: new Date("2026-10-20T00:00:00Z"),
  status: "delivered",
  fulfillmentMethod: "delivery",
  paymentMethod: "cash-on-delivery",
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

describe("Returns on the Order detail page", () => {
  it("lists the Order's Returns with number, status and amount", () => {
    render(
      <OrderDetailView
        order={detail()}
        modules={RETURNS}
        returns={[ret({}), ret({ id: 16, number: "RMA-16", status: "refunded", amount: 5_000 })]}
      />,
    );

    const card = screen.getByRole("heading", { name: "Returns" }).closest("section") as HTMLElement;
    const rows = within(card).getAllByRole("row").slice(1);

    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("RMA-15")).toBeTruthy();
    expect(within(rows[0]).getByText("Pending Review")).toBeTruthy();
    expect(within(rows[0]).getByText("₱219.00")).toBeTruthy();
    expect(within(rows[1]).getByText("RMA-16")).toBeTruthy();
    expect(within(rows[1]).getByText("Completed · Refunded")).toBeTruthy();
    expect(within(rows[1]).getByText("₱50.00")).toBeTruthy();
  });

  it("says so when the Order has no Returns", () => {
    render(<OrderDetailView order={detail()} modules={RETURNS} returns={[]} />);

    expect(screen.getByText("No Returns on this Order.")).toBeTruthy();
  });

  it("says so when the Returns could not be read, without hiding the Order", () => {
    render(<OrderDetailView order={detail()} modules={RETURNS} returns={null} />);

    expect(screen.getByText(/Returns could not be loaded/)).toBeTruthy();
    expect(screen.getByText("Halaya")).toBeTruthy();
  });

  it("shows no Returns, and no Return action, to Staff without the Returns Module", () => {
    for (const modules of [[], ["Orders"], ["Payments", "Fulfilment"]]) {
      const view = render(<OrderDetailView order={detail()} returns={[ret({})]} modules={modules} />);

      expect(screen.queryByRole("heading", { name: "Returns" })).toBeNull();
      expect(screen.queryByText("RMA-15")).toBeNull();
      view.unmount();
    }
  });

  it("shows a replacement as in progress until its Replacement Order is delivered", () => {
    const { unmount } = render(<OrderDetailView order={detail()} modules={RETURNS} returns={[ret({ status: "replaced", replacement: { orderId: 90, status: "dispatched" } })]} />);
    expect(screen.getByText("Replacement in progress")).toBeTruthy();
    unmount();
    render(<OrderDetailView order={detail()} modules={RETURNS} returns={[ret({ status: "replaced", replacement: { orderId: 90, status: "delivered" } })]} />);
    expect(screen.getByText("Completed · Replaced")).toBeTruthy();
  });

  it("shows how the Returns ended to Staff without the Returns Module, without the Returns themselves", () => {
    const summary = { replacementFor: null, returns: [
      { id: 15, number: "RMA-15", label: "Completed · Refunded", detail: "₱1,200.00 by GCash", replacementOrderId: null },
      { id: 16, number: "RMA-16", label: "Replacement in progress", detail: "Replacement Order #90", replacementOrderId: 90 },
    ] };
    render(<OrderDetailView order={detail()} modules={["Payments"]} returnSummary={summary} />);
    const card = screen.getByRole("region", { name: "Return outcome" });
    expect(within(card).getByText("RMA-15").closest("li")?.textContent).toBe("RMA-15 · Completed · Refunded · ₱1,200.00 by GCash");
    expect(within(card).getByText("RMA-16").closest("li")?.textContent).toBe("RMA-16 · Replacement in progress · Replacement Order #90");
    expect(screen.queryByRole("heading", { name: "Returns" })).toBeNull();
    expect(within(card).queryByRole("link")).toBeNull();
  });

  it("says what a Replacement Order replaces, linking the Return only for Returns Staff", () => {
    const summary = { returns: [], replacementFor: { orderId: 7, returnId: 15 } };
    const { unmount } = render(<OrderDetailView order={detail()} modules={["Fulfilment"]} returnSummary={summary} />);
    expect(screen.getByTestId("replacement-for").textContent).toBe("Replacement for Order #7 · RMA-15 · ₱0.00");
    expect(screen.queryByRole("link", { name: "RMA-15" })).toBeNull();
    unmount();
    render(<OrderDetailView order={detail()} modules={RETURNS} returnSummary={summary} />);
    expect(screen.getByRole("link", { name: "RMA-15" }).getAttribute("href")).toBe("/refund-requests/15");
  });

  it("offers Returns Staff no Return action here: each row only opens its Return", () => {
    render(<OrderDetailView order={detail()} returns={[ret({})]} modules={RETURNS} />);

    const card = screen.getByRole("heading", { name: "Returns" }).closest("section") as HTMLElement;

    // The column sort headings and the Sort and filter dropdowns are the only buttons: none acts on a Return.
    const actions = within(card).queryAllByRole("button").filter((b) => b.getAttribute("aria-haspopup") !== "menu" && !/^Sort by |, sorted /.test(b.getAttribute("aria-label") ?? ""));
    expect(actions).toHaveLength(0);
    const links = within(card).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/refund-requests/15"]);
    expect(links[0].closest("tr")?.className).toContain("relative");
  });

  it("shows a received Order as Completed, every step done, with Received as its stored status", () => {
    render(<OrderDetailView order={detail({ status: "received" })} />);

    expect(screen.getByText("Status: Received")).toBeTruthy();
    const steps = screen.getByRole("list", { name: "Order progress" });
    expect([...steps.querySelectorAll("li")].every((li) => li.getAttribute("data-done") === "true")).toBe(true);
    expect(steps.querySelector("[aria-current=step]")).toBeNull();
  });

  it("says on the progress that the Order has a Return", () => {
    render(<OrderDetailView order={detail({ status: "received" })} returnSummary={{ returns: [{ id: 15 } as never], replacementFor: null }} />);

    expect(screen.getAllByRole("note").map((n) => n.textContent)).toContain("This Order has a Return. It is also under Returns.");
  });
});

const profile = (overrides: Partial<CustomerProfile> = {}): CustomerProfile => ({
  id: "c1",
  name: "Maria Santos",
  firstName: "Maria",
  middleName: null,
  lastName: "Santos",
  email: "maria@example.com",
  contactNumber: "0917 555 0142",
 
  customerSince: new Date("2026-03-01T00:00:00Z"),
  stage: "repeat",
  defaultCity: "Antipolo",
  orders: 1,
  totalSpent: 115_000,
  averageOrder: 115_000,
  lastOrder: new Date("2026-10-12T00:00:00Z"),
  feedbackCount: 0,
  averageRating: null,
  addresses: [],
  orderHistory: [],
  cart: { lines: [], total: 0 },
 
  returns: [],
  ...overrides,
});

function openReturnsTab(name: string) {
  const tab = screen.getByRole("tab", { name });

  fireEvent.mouseDown(tab, { button: 0 });
  fireEvent.click(tab);
}

describe("Returns on the Customer Profile", () => {
  it("lists the Customer's Returns in their own tab, with the Order each belongs to", () => {
    render(
      <CustomerProfileView
        profile={profile({ returns: [ret({}), ret({ id: 16, number: "RMA-16", orderId: 1001, status: "declined" })] })}
        canOpenOrder
        canViewReturns
      />,
    );

    openReturnsTab("Returns 2");

    const rows = screen.getAllByRole("row").slice(1);

    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("RMA-15")).toBeTruthy();
    expect(within(rows[0]).getByRole("link", { name: "#1042" }).getAttribute("href")).toBe("/orders/1042");
    expect(within(rows[0]).getByText("Pending Review")).toBeTruthy();
    expect(within(rows[0]).getByText("₱219.00")).toBeTruthy();
    expect(within(rows[1]).getByText("Rejected")).toBeTruthy();
  });

  it("does not link to Orders the viewer cannot open", () => {
    render(<CustomerProfileView profile={profile({ returns: [ret({})] })} canViewReturns />);

    openReturnsTab("Returns 1");

    expect(screen.queryByRole("link", { name: "#1042" })).toBeNull();
    expect(screen.getByText("#1042")).toBeTruthy();
  });

  it("shows no Returns tab to Staff without the Returns Module", () => {
    render(<CustomerProfileView profile={profile({ returns: [ret({})] })} />);

    expect(screen.queryByRole("tab", { name: /Returns/ })).toBeNull();
    expect(screen.queryByText("RMA-15")).toBeNull();
  });

  it("says so for a Customer with no Returns", () => {
    render(<CustomerProfileView profile={profile()} canViewReturns />);

    openReturnsTab("Returns 0");

    expect(screen.getByText("This customer has no Returns.")).toBeTruthy();
  });

  it("says so when the Returns could not be read", () => {
    render(<CustomerProfileView profile={profile({ returns: null })} canViewReturns />);

    openReturnsTab("Returns");

    expect(screen.getByText(/Returns could not be loaded/)).toBeTruthy();
  });
});
