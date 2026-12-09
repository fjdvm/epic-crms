// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { bookLalamoveAndDispatch, dispatchOrder, updateDispatchRecord } from "@/features/orders/actions";
import { DispatchRecordCard } from "@/features/orders/dispatch-record-card";
import { LINK_REQUIRED_REASON, RIDER_NAME_REQUIRED_REASON, RIDER_PHONE_REQUIRED_REASON, RIDER_PLATE_REQUIRED_REASON, checkBooking, linkProblem, type DispatchRecord } from "@/features/orders/dispatch-record";
import { FulfilmentBoardView } from "@/features/orders/fulfilment-board";
import { OrderDetailView } from "@/features/orders/order-detail";
import type { OrderDetail } from "@/features/orders/orders";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/features/files/client", () => ({ uploadFile: vi.fn() }));
vi.mock("@/features/orders/actions", () => ({
  updateDispatchRecord: vi.fn(), dispatchOrder: vi.fn(), bookLalamoveAndDispatch: vi.fn(), startPreparing: vi.fn(), loadPackingSlip: vi.fn(), deliverOrder: vi.fn(),
  quoteDeliveryFee: vi.fn(), cancelOrder: vi.fn(),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const record = (overrides: Partial<DispatchRecord> = {}): DispatchRecord => ({
  courier: "Lalamove", trackingUrl: null, rider: { name: "Juan", phone: "0917 123 4567", plate: "ABC 123" }, ...overrides,
});
const deferred = <T,>() => { let settle!: (value: T) => void; const promise = new Promise<T>(r => (settle = r)); return { promise, settle }; };

describe("the booking rules, shared by the form and the server", () => {
  const full = { courier: "Grab", trackingUrl: "https://share.grab.com/a", riderName: " Juan ", riderPhone: "0917 123 4567", riderPlate: "ABC 123" };
  it("needs a courier, an https link and every rider detail, and limits length", () => {
    expect(checkBooking(full)).toEqual({ ok: true, booking: {
      name: "Grab", trackingUrl: "https://share.grab.com/a", riderName: "Juan", riderPhone: "09171234567", riderPlate: "ABC 123",
    } });
    expect(checkBooking({ courier: "Grab" })).toMatchObject({ ok: false });
    expect(checkBooking({ ...full, trackingUrl: "  " })).toEqual({ ok: false, reason: LINK_REQUIRED_REASON });
    expect(checkBooking({ ...full, riderName: "" })).toEqual({ ok: false, reason: RIDER_NAME_REQUIRED_REASON });
    expect(checkBooking({ ...full, riderPhone: " " })).toEqual({ ok: false, reason: RIDER_PHONE_REQUIRED_REASON });
    expect(checkBooking({ ...full, riderPlate: undefined })).toEqual({ ok: false, reason: RIDER_PLATE_REQUIRED_REASON });
    expect(checkBooking({ courier: "Other" })).toMatchObject({ ok: false });
    expect(checkBooking(undefined)).toMatchObject({ ok: false });
    expect(linkProblem("https://share.lalamove.com/a?b=1")).toBeNull();
    for (const bad of ["http://a.com", "ftp://a.com", "share.lalamove.com", "https://", "https://a.com/ b", "javascript:alert(1)", `https://a.com/${"x".repeat(2100)}`]) {
      expect(linkProblem(bad), bad).not.toBeNull();
    }
  });
});

describe("the Dispatch card", () => {
  it("shows the courier, 'No link yet' and the rider details when it was given them", () => {
    render(<DispatchRecordCard orderId={7} record={record()} editable />);
    const card = screen.getByTestId("dispatch-record");
    expect(within(card).getByText("Lalamove")).toBeTruthy();
    expect(within(card).getByText("No link yet")).toBeTruthy();
    expect(within(card).getByText("Juan")).toBeTruthy();
    expect(within(card).getByText("0917 123 4567")).toBeTruthy();
  });

  it("shows no rider rows when the viewer was not given rider details", () => {
    render(<DispatchRecordCard orderId={7} record={record({ rider: null, trackingUrl: "https://share.lalamove.com/a" })} editable={false} />);
    expect(screen.queryByText("Rider")).toBeNull();
    expect(screen.queryByText("Juan")).toBeNull();
    // A long share link reads "Open tracking"; the full address is its href and tooltip.
    const link = screen.getByRole("link", { name: "Open tracking" });
    expect(link.getAttribute("href")).toBe("https://share.lalamove.com/a");
    expect(link.getAttribute("title")).toBe("https://share.lalamove.com/a");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.queryByRole("button", { name: "Edit dispatch details" })).toBeNull();
  });

  it("reads 'Not assigned yet' instead of empty rider rows, and falls back to Lalamove's rider", () => {
    const empty = record({ rider: { name: null, phone: null, plate: null } });
    const { unmount } = render(<DispatchRecordCard orderId={7} record={empty} editable={false} />);
    expect(screen.getByText("Not assigned yet")).toBeTruthy();
    expect(screen.queryByText("Rider contact")).toBeNull();
    unmount();
    const booking = { id: "b1", status: "ON_GOING", price: 105, shareLink: "https://share.lalamove.com/b", bookedBy: "Jude", driver: { name: "Pedro", plate: "XYZ 9", phone: null } };
    render(<DispatchRecordCard orderId={7} record={empty} editable={false} lalamove={{ booking, quote: 120, live: true }} />);
    const card = screen.getByTestId("dispatch-record");
    expect(within(card).getByText("Pedro · XYZ 9")).toBeTruthy();
    // While the booking is out its stage heads the card, and the fee rows sit in the same card.
    expect(within(card).getByRole("list", { name: "Lalamove delivery stage" })).toBeTruthy();
    expect(within(card).queryByText("Lalamove status")).toBeNull();
    expect(within(within(card).getByTestId("lalamove-booking")).getByText("Quoted at checkout")).toBeTruthy();
  });

  it("asks first, shows the new link at once, and rolls back with the reason when the server refuses", async () => {
    const pending = deferred<Awaited<ReturnType<typeof updateDispatchRecord>>>();
    vi.mocked(updateDispatchRecord).mockReturnValue(pending.promise);
    render(<DispatchRecordCard orderId={7} record={record()} editable />);
    fireEvent.click(screen.getByRole("button", { name: "Edit dispatch details" }));
    const dialog = screen.getByRole("alertdialog", { name: "Change the dispatch details of Order #7?" });
    expect((within(dialog).getByLabelText("Rider name") as HTMLInputElement).value).toBe("Juan");
    fireEvent.change(within(dialog).getByLabelText("Booking share link"), { target: { value: "http://bad" } });
    expect(within(dialog).getByRole("alert").textContent).toContain("https://");
    expect((within(dialog).getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Booking share link"), { target: { value: "https://share.lalamove.com/z" } });
    expect(updateDispatchRecord).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));

    expect(updateDispatchRecord).toHaveBeenCalledWith(7, expect.objectContaining({ courier: "Lalamove", trackingUrl: "https://share.lalamove.com/z", riderName: "Juan" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("link", { name: "Open tracking" }).getAttribute("href")).toBe("https://share.lalamove.com/z");
    await act(async () => pending.settle({ ok: false, reason: "Order already changed." }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Order already changed."));
    expect(screen.getByText("No link yet")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Open tracking" })).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });
});

const detail = (overrides: Partial<OrderDetail>): OrderDetail => ({
  id: 7, status: "dispatched", createdAt: new Date("2026-10-20T00:00:00Z"), fulfillmentMethod: "delivery", paymentMethod: "gcash",
  lines: [{ product: "Halaya", size: "500g", quantity: 2, price: 50_000 }], subtotal: 100_000, discount: 0, deliveryFee: 15_000, total: 115_000,
  proofRejections: 0, deliveryPhotoFileId: null, deliveryPhotoRemovedAt: null, paidBy: null, codCollection: null, packedBy: null,
  address: null, feedback: null, paymentProof: null, paymentLabel: "Paid", customer: { id: "c1", name: "Maria Santos" },
  ...overrides,
} as OrderDetail);

describe("the Order page", () => {
  const view = (props: Partial<Parameters<typeof OrderDetailView>[0]>) =>
    render(<OrderDetailView role="staff" order={detail({})} modules={["Orders", "Fulfilment"]} returns={[]} reservations={new Map()} dispatch={record()} {...props} />);

  it("keeps the header tidy: the flag as a banner, the status in the details line, Lalamove's stage in the Dispatch card", () => {
    const booking = { id: "b1", status: "ASSIGNING_DRIVER", price: 105, shareLink: "https://share.lalamove.com/b", bookedBy: "Jude", driver: null };
    view({
      order: detail({ lalamoveBooking: booking, lalamoveLive: true }),
      failedDeliveryFlag: { orderId: 5622, reason: "Recipient unreachable", at: "2026-12-01" },
    });
    // The flag is a banner under the header, not a pill beside the title.
    const flag = screen.getByTestId("failed-delivery-flag");
    expect(flag.textContent).toContain("Order #5622");
    expect(flag.getAttribute("role")).toBe("note");
    expect(screen.getByRole("heading", { level: 1 }).parentElement?.contains(flag)).toBe(false);
    expect(screen.getByText("Status: Dispatched")).toBeTruthy();
    // One stage tracker, inside the Dispatch card, not above Mark as delivered.
    const stages = screen.getAllByRole("list", { name: "Lalamove delivery stage" });
    expect(stages).toHaveLength(1);
    expect(screen.getByTestId("dispatch-record").contains(stages[0])).toBe(true);
    expect(screen.queryByText("Open Lalamove tracking")).toBeNull();
  });

  it("lets Staff edit while dispatched, but not once delivered", () => {
    const { unmount } = view({});
    expect(screen.getByRole("button", { name: "Edit dispatch details" })).toBeTruthy();
    unmount();
    const delivered = view({ order: detail({ status: "delivered" }) });
    expect(screen.getByTestId("dispatch-record")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit dispatch details" })).toBeNull();
    delivered.unmount();
  });

  it.each([null])("is read-only for an unknown Role (%s)", role => {
    view({ role, dispatch: record({ rider: null }) });
    expect(screen.getByTestId("dispatch-record")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit dispatch details" })).toBeNull();
    expect(screen.queryByText("Juan")).toBeNull();
  });
});

describe("dispatching from the board", () => {
  it("needs the courier, link and every rider detail, and the move shows at once", async () => {
    const pending = deferred<Awaited<ReturnType<typeof dispatchOrder>>>();
    vi.mocked(dispatchOrder).mockReturnValue(pending.promise);
    render(<FulfilmentBoardView board={{ orders: [{
      id: 3, createdAt: new Date(), customerId: "c1", customerName: "Maria", lines: [], total: 1000, status: "preparing", paymentLabel: "Paid",
      fulfillmentMethod: "delivery", paymentMethod: "gcash", deliveredAt: null, packedBy: null, failedOpen: false, courier: null, lalamove: null, cashToRecord: false,
    }] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark as dispatched" }));
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: "I booked it myself" }));
    const confirm = within(dialog).getByRole("button", { name: "Mark as dispatched" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("radio", { name: "Grab" }));
    expect(confirm.disabled).toBe(true);
    // An empty required box says so only after Staff leave it.
    const name = within(dialog).getByLabelText("Rider name");
    expect(within(dialog).queryByText(RIDER_NAME_REQUIRED_REASON)).toBeNull();
    fireEvent.blur(name);
    expect(within(dialog).getByText(RIDER_NAME_REQUIRED_REASON)).toBeTruthy();
    fireEvent.change(name, { target: { value: "Juan" } });
    fireEvent.change(within(dialog).getByLabelText("Rider contact"), { target: { value: "09171234567" } });
    fireEvent.change(within(dialog).getByLabelText("Plate no."), { target: { value: "ABC 123" } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Booking share link"), { target: { value: "ftp://x" } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Booking share link"), { target: { value: "https://share.grab.com/x" } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    expect(dispatchOrder).toHaveBeenCalledWith(3, { courier: "Grab", trackingUrl: "https://share.grab.com/x", riderName: "Juan", riderPhone: "09171234567", riderPlate: "ABC 123" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await act(async () => pending.settle({ ok: false, reason: "Another Staff member has already moved this Order." }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Another Staff member has already moved this Order."));
  });
});

describe("booking Lalamove from the dispatch dialog", () => {
  const board = () => render(<FulfilmentBoardView board={{ orders: [{
    id: 4, createdAt: new Date(), customerId: "c1", customerName: "Maria", lines: [], total: 1000, status: "preparing", paymentLabel: "Paid",
    fulfillmentMethod: "delivery", paymentMethod: "gcash", deliveredAt: null, packedBy: null, failedOpen: false, courier: null, lalamove: null, cashToRecord: false,
  }] }} />);

  it("sends an optional note to the rider, shown only when booking Lalamove here", () => {
    vi.mocked(bookLalamoveAndDispatch).mockReturnValue(new Promise(() => {}));
    board();
    fireEvent.click(screen.getByRole("button", { name: "Mark as dispatched" }));
    const dialog = screen.getByRole("alertdialog");
    const note = within(dialog).getByLabelText("Note to the rider (optional)");
    expect(note.getAttribute("maxLength")).toBe("200");
    fireEvent.change(note, { target: { value: " Call on arrival " } });
    expect(within(dialog).getByText("17/200")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("radio", { name: "I booked it myself" }));
    expect(within(dialog).queryByLabelText("Note to the rider (optional)")).toBeNull();
    fireEvent.click(within(dialog).getByRole("radio", { name: "Book Lalamove now" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Book Lalamove and dispatch" }));
    expect(bookLalamoveAndDispatch).toHaveBeenCalledWith(4, "Call on arrival");
  });

  it("books without courier fields and waits for Lalamove instead of moving the Order at once", async () => {
    const pending = deferred<Awaited<ReturnType<typeof bookLalamoveAndDispatch>>>();
    vi.mocked(bookLalamoveAndDispatch).mockReturnValue(pending.promise);
    board();
    fireEvent.click(screen.getByRole("button", { name: "Mark as dispatched" }));
    const dialog = screen.getByRole("alertdialog");
    // Book Lalamove now is the default.
    expect(within(dialog).getByRole("radio", { name: "Book Lalamove now" }).getAttribute("aria-checked")).toBe("true");
    expect(within(dialog).queryByLabelText("Booking share link")).toBeNull();
    expect(within(dialog).getByTestId("lalamove-booking-note").textContent).toContain("tracking link goes to the Customer");
    fireEvent.click(within(dialog).getByRole("button", { name: "Book Lalamove and dispatch" }));
    expect(bookLalamoveAndDispatch).toHaveBeenCalledWith(4, undefined);
    expect(dispatchOrder).not.toHaveBeenCalled();
    // An outside effect: the dialog stays open with its busy label until Lalamove answers.
    expect(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Booking Lalamove…" })).toBeTruthy();
    await act(async () => pending.settle({ ok: false, reason: "Lalamove refused the booking: Out of service area" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Lalamove refused the booking: Out of service area"));
  });
});
