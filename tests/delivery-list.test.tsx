// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { startPreparing } from "@/features/orders/actions";
import { DeliveryListView } from "@/features/orders/delivery-list";
import { bookingLabel } from "@/features/orders/delivery-layout";
import type { FulfilmentOrder } from "@/features/orders/fulfilment";
import { chooseFilter, chooseSort, dropdownButton } from "./filter-menu-helper";

vi.mock("@/features/files/client", () => ({ uploadFile: vi.fn() }));
vi.mock("@/features/files/actions", () => ({ importDeliveryPhotoLink: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/orders/actions", () => ({
  quoteDeliveryFee: vi.fn(), cancelOrder: vi.fn(), startPreparing: vi.fn(), loadPackingSlip: vi.fn(),
  dispatchOrder: vi.fn(), deliverOrder: vi.fn(), bookLalamoveAndDispatch: vi.fn(),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const order = (overrides: Partial<FulfilmentOrder>): FulfilmentOrder => ({
  id: 1042, createdAt: new Date("2026-11-30T00:00:00Z"), customerId: "c1", customerName: "Maria Santos",
  lines: [{ product: "Halaya", quantity: 2 }], total: 115_000, status: "paid", paymentLabel: "Paid",
  fulfillmentMethod: "delivery", paymentMethod: "gcash", deliveredAt: null, failedOpen: false, packedBy: null,
  courier: null, lalamove: null, cashToRecord: false, ...overrides,
});

const row = (id: number) => screen.getByRole("link", { name: `Delivery of Order #${id}` }).closest("li") as HTMLElement;

describe("the Delivery list", () => {
  it("sorts by Priority on All: an open failed delivery, then To pack oldest first, then out for delivery", () => {
    render(<DeliveryListView board={{ orders: [
      order({ id: 1, status: "dispatched", createdAt: new Date("2026-11-01T00:00:00Z") }),
      order({ id: 2, status: "paid", createdAt: new Date("2026-11-29T00:00:00Z") }),
      order({ id: 3, status: "paid", createdAt: new Date("2026-11-20T00:00:00Z") }),
      order({ id: 4, status: "dispatched", failedOpen: true, createdAt: new Date("2026-11-30T00:00:00Z") }),
    ] }} />);
    fireEvent.click(screen.getByRole("tab", { name: /^All \d/ }));
    const ids = () => screen.getAllByRole("link", { name: /^Delivery of Order #/ }).map((l) => l.textContent);
    expect(dropdownButton("Sort", "Priority")).toBeTruthy();
    expect(ids()).toEqual(["#4", "#3", "#2", "#1"]);
    chooseSort("Order no. (highest)");
    expect(ids()).toEqual(["#4", "#3", "#2", "#1"]);
    chooseSort("Placed (newest)");
    expect(ids()).toEqual(["#4", "#2", "#3", "#1"]);
  });

  it("moves an open failed delivery off All active and Out for delivery, onto Failed", () => {
    render(<DeliveryListView board={{ orders: [
      order({ id: 1, status: "dispatched" }),
      order({ id: 2, status: "dispatched", failedOpen: true }),
    ] }} />);
    const tabNamed = (name: RegExp) => screen.getByRole("tab", { name });
    expect(tabNamed(/^All active/).textContent).toBe("All active 1");
    expect(tabNamed(/^Out for delivery/).textContent).toBe("Out for delivery 1");
    expect(tabNamed(/^Failed/).textContent).toBe("Failed 1");
    expect(screen.getByRole("link", { name: "Delivery of Order #1" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Delivery of Order #2" })).toBeNull();
    fireEvent.click(tabNamed(/^Out for delivery/));
    expect(screen.queryByRole("link", { name: "Delivery of Order #2" })).toBeNull();
    fireEvent.click(tabNamed(/^Failed/));
    expect(screen.getByRole("link", { name: "Delivery of Order #2" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Delivery of Order #1" })).toBeNull();
    // Its Status is a plain pill: no Mark as delivered while the failed delivery is open.
    expect(within(row(2)).queryByRole("button")).toBeNull();
  });

  it("narrows the rows and the tab counts with the filter dropdowns", () => {
    render(<DeliveryListView board={{ orders: [
      order({ id: 1, status: "dispatched", courier: { name: "Lalamove", trackingUrl: null, rider: null } }),
      order({ id: 2, status: "dispatched", courier: { name: "Grab", trackingUrl: null, rider: null } }),
      order({ id: 3, status: "paid", paymentMethod: "cash-on-delivery" }),
    ] }} />);
    expect(screen.getByRole("tab", { name: /^All active/ }).textContent).toBe("All active 3");

    chooseFilter("Courier", "Lalamove");
    expect(screen.getByRole("link", { name: "Delivery of Order #1" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Delivery of Order #2" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Delivery of Order #3" })).toBeNull();
    expect(screen.getByRole("tab", { name: /^All active/ }).textContent).toBe("All active 1");

    chooseFilter("Courier", "Not booked");
    expect(screen.getByRole("link", { name: "Delivery of Order #3" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Delivery of Order #1" })).toBeNull();
    expect(dropdownButton("Courier", "Not booked")).toBeTruthy();

    chooseFilter("Payment", "GCash");
    expect(screen.queryByRole("link", { name: "Delivery of Order #3" })).toBeNull();
  });

  it("says nothing matches, with Clear filters, when the filters leave a tab empty", () => {
    render(<DeliveryListView board={{ orders: [
      order({ id: 1, status: "dispatched", courier: { name: "Lalamove", trackingUrl: null, rider: null } }),
      order({ id: 2, status: "paid" }),
    ] }} />);
    chooseFilter("Courier", "Lalamove");
    fireEvent.click(screen.getByRole("tab", { name: /^To pack/ }));
    expect(screen.getByText("No deliveries match.")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Clear filters" }).at(-1)!);
    expect(screen.getByRole("link", { name: "Delivery of Order #2" })).toBeTruthy();
  });

  it("shows each delivery's courier, booking, rider and Lalamove status, and opens its details", () => {
    render(<DeliveryListView board={{ orders: [
      order({ id: 1, status: "dispatched", courier: { name: "Lalamove", trackingUrl: "https://share.lalamove.com/x", rider: "Juan" },
        lalamove: { status: "PICKED_UP", updatedAt: new Date() } }),
      order({ id: 2, status: "dispatched", courier: { name: "Grab", trackingUrl: "https://grab.com/x", rider: null } }),
    ] }} />);
    expect(within(row(1)).getByText("Lalamove")).toBeTruthy();
    expect(within(row(1)).getByText("Booked in CREOMS")).toBeTruthy();
    expect(within(row(1)).getByText("Juan")).toBeTruthy();
    expect(within(row(1)).getByText("Picked up")).toBeTruthy();
    expect(within(row(2)).getByText("Manual link")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Delivery of Order #1" }).getAttribute("href")).toBe("/delivery/1");
  });

  it("shows a delivered Order as Delivered, flags cash still to record, and filters by tab", () => {
    render(<DeliveryListView board={{ orders: [
      order({ id: 5, status: "delivered", paymentMethod: "cash-on-delivery", deliveredAt: new Date(), cashToRecord: true,
        courier: { name: "Lalamove", trackingUrl: null, rider: null }, lalamove: { status: "COMPLETED", updatedAt: new Date() } }),
      order({ id: 6, status: "paid" }),
    ] }} />);
    expect(screen.queryByRole("link", { name: "Delivery of Order #5" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Completed/ }));
    expect(within(row(5)).getByText("Delivered")).toBeTruthy();
    expect(within(row(5)).getByText("Delivered by Lalamove")).toBeTruthy();
    expect(within(row(5)).getByText("Cash to record")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Delivery of Order #6" })).toBeNull();
  });

  it("moves an Order on at once from its status, and rolls it back with the reason on refusal", async () => {
    let settle!: (value: Awaited<ReturnType<typeof startPreparing>>) => void;
    vi.mocked(startPreparing).mockReturnValue(new Promise((resolve) => (settle = resolve)));
    render(<DeliveryListView board={{ orders: [order({})] }} />);
    fireEvent.click(within(row(1042)).getByRole("button"));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Pack order" }));
    await waitFor(() => expect(within(row(1042)).getByRole("button").textContent).toContain("Preparing"));
    await act(async () => settle({ ok: false, reason: "IMS deduction could not be confirmed. Refresh before retrying." }));
    expect(toast.error).toHaveBeenCalledWith("IMS deduction could not be confirmed. Refresh before retrying.");
    await waitFor(() => expect(within(row(1042)).getByRole("button").textContent).not.toContain("Preparing"));
  });

  it("names how each Order is booked", () => {
    expect(bookingLabel({ courier: null, lalamove: null })).toBe("Not booked yet");
    expect(bookingLabel({ courier: { name: "Grab", trackingUrl: null, rider: null }, lalamove: null })).toBe("Manual, no link");
  });
});
