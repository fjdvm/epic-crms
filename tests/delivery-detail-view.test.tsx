// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import Loading from "@/app/(app)/delivery/[id]/loading";
import { recordCodCash } from "@/features/orders/actions";
import type { DeliveryDetail } from "@/features/orders/delivery-detail";
import { DeliveryDetailView, since } from "@/features/orders/delivery-detail-view";
import type { LalamoveLive } from "@/lib/storefront";

const refresh = vi.fn();
const map = vi.hoisted(() => ({ pins: null as unknown }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("next/dynamic", () => ({ default: () => (props: { pins: unknown; label: string }) => { map.pins = props.pins; return <div role="img" aria-label={props.label} />; } }));
vi.mock("@/features/orders/actions", () => ({ recordCodCash: vi.fn() }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const now = new Date("2026-11-30T06:10:00Z");
const delivery = (overrides: Partial<DeliveryDetail> = {}): DeliveryDetail => ({
  id: 7, status: "dispatched", fulfillmentMethod: "delivery", paymentMethod: "gcash", total: 59300, customerName: "Maria Santos",
  address: "1 Rizal St, San Roque, Antipolo, Rizal", dropOff: { lat: 14.57, lng: 121.08 }, courier: "Lalamove",
  trackingUrl: "https://share.lalamove.com/x", rider: { name: "Juan", plate: "ABC 1234", phone: "09181234567" },
  packedBy: "Liza", packedAt: new Date("2026-11-30T05:00:00Z"), dispatchedAt: new Date("2026-11-30T05:30:00Z"), deliveredAt: null,
  deliveryPhotoFileId: null, cod: null, failedOpen: false,
  booking: { id: "LL1", status: "ON_GOING", shareLink: "https://share.lalamove.com/x", price: 10500, bookedBy: "Ana Reyes",
    bookedAt: new Date("2026-11-30T05:20:00Z"), updatedAt: new Date("2026-11-30T05:40:00Z"), completedAt: null, podImageUrl: null },
  ...overrides,
});
const live = (overrides: Partial<LalamoveLive> = {}): LalamoveLive => ({
  lalamoveOrderId: "LL1", status: "PICKED_UP", shareLink: "https://share.lalamove.com/x", priceInCentavos: 10500, checkoutQuoteInCentavos: 9300,
  price: { base: 9000, extraMileage: 1500, surcharge: null, total: 10500 }, distanceMeters: 5200, stops: [],
  rider: { name: "Juan Dela Cruz", phone: "+639181234567", plate: "ABC 1234", photo: null, location: { lat: 14.58, lng: 121.09, updatedAt: "2026-11-30T06:05:00Z" } },
  podImageUrl: null, bookedByName: "Ana Reyes", bookedAt: "", updatedAt: "", completedAt: null, live: true, route: null, ...overrides,
});

describe("one delivery's details", () => {
  it("draws the road route the storefront read when there is no live page, and keeps it once delivered, without the rider (#842)", () => {
    const route = { line: [[14.58, 121.09], [14.575, 121.085], [14.57, 121.08]] as [number, number][], distanceMeters: 1200, durationSeconds: 300, approximate: false };
    render(<DeliveryDetailView delivery={delivery({ booking: { ...delivery().booking!, shareLink: null } })} live={live({ route, shareLink: null })} photoUrl={undefined} now={now} />);
    expect(map.pins).toMatchObject({ route });
    cleanup();
    render(<DeliveryDetailView delivery={delivery({ status: "delivered", deliveredAt: new Date("2026-11-30T07:00:00Z") })} live={live({ route, status: "COMPLETED" })} photoUrl={undefined} now={now} />);
    expect(map.pins).toMatchObject({ route, rider: null });
  });

  it("while a Lalamove booking runs, the map is Lalamove's own live page, with no Refresh location (owner's decision, 2026-12-02)", () => {
    map.pins = null;
    render(<DeliveryDetailView delivery={delivery()} live={live()} photoUrl={undefined} now={now} />);
    const frame = screen.getByTitle("Live delivery map for Order #7") as HTMLIFrameElement;
    expect(frame.getAttribute("src")).toBe("https://share.lalamove.com/x");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin allow-popups");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(map.pins).toBeNull();
    expect(screen.queryByRole("button", { name: /Refresh/ })).toBeNull();
    const courier = screen.getByRole("region", { name: "Courier" });
    expect(within(courier).getByText("Picked up")).toBeTruthy();
    expect(within(courier).getByText("Juan Dela Cruz · ABC 1234")).toBeTruthy();
    expect(within(courier).getByText("5.2 km")).toBeTruthy();
    expect(within(courier).getByText(/Customer paid ₱93\.00 at checkout/)).toBeTruthy();
  });

  it("puts the shop, the Customer's pin and the rider on the shop's map when the share link cannot be framed", () => {
    render(<DeliveryDetailView delivery={delivery({ booking: { ...delivery().booking!, shareLink: "https://tracker.example.com/x" } })} live={live({ shareLink: "https://tracker.example.com/x" })} photoUrl={undefined} now={now} />);
    expect(screen.queryByTitle(/Live delivery map/)).toBeNull();
    expect(map.pins).toEqual({ pickup: expect.any(Object), dropOff: { lat: 14.57, lng: 121.08 }, rider: { lat: 14.58, lng: 121.09 }, route: null });
  });

  it("shows the shop's map once the booking has ended", () => {
    render(<DeliveryDetailView delivery={delivery()} live={live({ status: "EXPIRED" })} photoUrl={undefined} now={now} />);
    expect(screen.queryByTitle(/Live delivery map/)).toBeNull();
    expect(screen.getByRole("img", { name: "Map of the delivery of Order #7" })).toBeTruthy();
  });

  it("shows the saved booking when Lalamove is down, and asks while the page is still loading", () => {
    const { unmount } = render(<DeliveryDetailView delivery={delivery()} live={null} liveProblem="Lalamove details could not be read." photoUrl={undefined} now={now} />);
    expect(screen.getByText("Lalamove details could not be read. Showing what the shop saved.")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Courier" })).getByText("Juan · ABC 1234")).toBeTruthy();
    unmount();
    render(<DeliveryDetailView delivery={delivery()} live={undefined} photoUrl={undefined} now={now} />);
    expect(screen.getByText("Asking Lalamove for the latest…")).toBeTruthy();
  });

  it("draws the shop-to-pin road route for a manual booking, which Lalamove gives none for (#842)", () => {
    const route = { line: [[14.56, 121.16], [14.565, 121.12], [14.57, 121.08]] as [number, number][], distanceMeters: 9000, durationSeconds: 900, approximate: false };
    render(<DeliveryDetailView delivery={delivery({ booking: null, courier: "Grab", trackingUrl: null })} live={null} route={route} photoUrl={undefined} now={now} />);
    expect(map.pins).toMatchObject({ route, rider: null });
    cleanup();
    render(<DeliveryDetailView delivery={delivery({ booking: null, courier: "Grab", trackingUrl: null })} live={null} photoUrl={undefined} now={now} />);
    expect(map.pins).toMatchObject({ route: null });
  });

  it("prefers Lalamove's own route to the shop-to-pin one", () => {
    const lalamove = { line: [[14.58, 121.09], [14.57, 121.08]] as [number, number][], distanceMeters: 1200, durationSeconds: 300, approximate: false };
    const shop = { line: [[1, 1], [2, 2]] as [number, number][], distanceMeters: 1, durationSeconds: 1, approximate: false };
    render(<DeliveryDetailView delivery={delivery({ booking: { ...delivery().booking!, shareLink: null } })} live={live({ route: lalamove, shareLink: null })} route={shop} photoUrl={undefined} now={now} />);
    expect(map.pins).toMatchObject({ route: lalamove });
  });

  it("shows a manual booking in full, without a live rider", () => {
    render(<DeliveryDetailView delivery={delivery({ booking: null, courier: "Grab", trackingUrl: "https://grab.com/t/1" })} live={null} photoUrl={undefined} now={now} />);
    expect(map.pins).toMatchObject({ rider: null, dropOff: { lat: 14.57, lng: 121.08 } });
    expect(screen.getByText(/live position is not available for manual bookings/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Refresh location" })).toBeNull();
    expect(screen.getByRole("link", { name: /tracking page/ }).getAttribute("href")).toBe("https://grab.com/t/1");
    expect(within(screen.getByRole("region", { name: "Courier" })).getByText("Juan · ABC 1234")).toBeTruthy();
  });

  it("shows a Lalamove delivery as delivered by Lalamove, with Lalamove's proof", () => {
    render(<DeliveryDetailView photoUrl={undefined} now={now}
      delivery={delivery({ status: "delivered", deliveredAt: new Date("2026-11-30T06:00:00Z"),
        booking: { ...delivery().booking!, status: "COMPLETED", completedAt: new Date(), podImageUrl: "https://pod.lalamove.com/1.jpg" } })}
      live={live({ status: "COMPLETED", podImageUrl: "https://pod.lalamove.com/1.jpg" })} />);
    expect(within(screen.getByRole("region", { name: "Delivery progress" })).getByText(/· by Lalamove/)).toBeTruthy();
    expect(screen.getByRole("img", { name: "Lalamove proof of delivery for Order #7" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Refresh location" })).toBeNull();
  });

  it("records a Lalamove-delivered COD Order's cash only once the store confirms, never optimistically, and says why it refused", async () => {
    let settle!: (value: Awaited<ReturnType<typeof recordCodCash>>) => void;
    vi.mocked(recordCodCash).mockReturnValue(new Promise((resolve) => (settle = resolve)));
    render(<DeliveryDetailView photoUrl={undefined} now={now} live={null}
      delivery={delivery({ status: "delivered", paymentMethod: "cash-on-delivery", deliveredAt: new Date(), booking: null })} />);
    fireEvent.click(screen.getByRole("button", { name: "Record cash collected" }));
    fireEvent.click(screen.getByRole("button", { name: "Record ₱593.00" }));
    expect(recordCodCash).toHaveBeenCalledWith(7, 59300);
    expect(screen.getByRole("button", { name: "Recording…" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByText(/recorded by/)).toBeNull();
    await act(async () => settle({ ok: false, reason: "The collected amount must equal the Order total." }));
    expect(screen.getByRole("alert").textContent).toBe("The collected amount must equal the Order total.");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the page at once while it loads", () => {
    render(<Loading />);
    expect(screen.getByRole("status", { name: "Loading delivery" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Delivery/ }).getAttribute("href")).toBe("/delivery");
  });

  it("says how long ago the rider was seen", () => {
    expect(since(null, now)).toBe("time unknown");
    expect(since("2026-11-30T06:09:50Z", now)).toBe("just now");
    expect(since("2026-11-30T04:10:00Z", now)).toBe("2 h ago");
  });
});

describe("no rider", () => {
  it("says why a packed Order is back in To ship", () => {
    const now = new Date("2026-12-06T04:00:00Z");
    render(<DeliveryDetailView delivery={delivery({ status: "preparing", booking: { ...delivery().booking!, status: "EXPIRED", noRiderAt: new Date("2026-12-06T03:00:00Z") } })} live={null} photoUrl={undefined} now={now} />);
    expect(screen.getByRole("note", { name: "No rider" }).textContent).toBe("Lalamove found no rider, so this Order is back in To ship. Book again or use a manual courier.");
    cleanup();
    render(<DeliveryDetailView delivery={delivery()} live={null} photoUrl={undefined} now={now} />);
    expect(screen.queryByRole("note", { name: "No rider" })).toBeNull();
  });
});

describe("the Order details card", () => {
  it("shows the Order's items and totals with a link to the Order, in place of the old Open Order link", () => {
    const order = {
      id: 7, customerName: "Maria Santos", status: "dispatched", paymentMethod: "gcash", fulfillmentMethod: "delivery",
      createdAt: new Date("2026-11-29T02:00:00Z"), lines: [{ id: 1, product: "Ube Halaya", size: "500g", quantity: 2, price: 39_900 }],
      subtotal: 79_800, deliveryFee: 10_500, total: 90_300, codToCollect: false, cod: null,
    };
    render(<DeliveryDetailView delivery={delivery()} order={order} live={null} photoUrl={undefined} now={now} />);
    const card = screen.getByRole("region", { name: "Order details" });
    expect(within(card).getByText(/Ube Halaya/)).toBeTruthy();
    expect(within(card).getByText("₱903.00")).toBeTruthy();
    expect(within(card).getByRole("link", { name: /View order/ }).getAttribute("href")).toBe("/orders/7");
    expect(screen.queryByRole("link", { name: "Open the full Order" })).toBeNull();
  });
});
