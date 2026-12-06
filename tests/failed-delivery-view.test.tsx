// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { toAttempts, type FailedAttempt } from "@/features/orders/failed-delivery";
import { changeFailedDelivery, rebookLalamove, sendRedeliveryFee } from "@/features/orders/failed-delivery-actions";
import { FailedDeliveryView } from "@/features/orders/failed-delivery-view";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, back: vi.fn() }), useParams: () => ({ id: "1042" }) }));
vi.mock("@/features/orders/failed-delivery-actions", () => ({ changeFailedDelivery: vi.fn(), sendRedeliveryFee: vi.fn(), rebookLalamove: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const order = { id: 7, status: "dispatched", customerName: "Ana Reyes", paymentMethod: "cod", total: 79_800, lines: [{ product: "Smooth tub", quantity: 2 }] };
const attempt = (o: Partial<FailedAttempt> = {}): FailedAttempt => ({
  id: "11111111-1111-4111-8111-111111111111", orderId: 7, reason: "Customer not home", nextStep: "rebook", customerMessage: "Hi",
  staffName: "Sam", createdAt: "2026-11-10T00:00:00.000Z", disposition: null, disposedAt: null, rebookedAt: null, courier: null, source: "staff", ...o,
});
const none = { waiting: false };

describe("the Failed delivery screen", () => {
  it("changes the reason at once and records it only after Staff confirm, waiting for the server", async () => {
    vi.mocked(changeFailedDelivery).mockResolvedValue({ ok: true, attemptId: "x" });
    render(<FailedDeliveryView order={order} attempts={[]} role="staff" writeOff={none} />);
    fireEvent.click(screen.getByRole("radio", { name: "Refused the item" }));
    expect(screen.getByRole("radio", { name: "Refused the item" }).getAttribute("aria-checked")).toBe("true");
    expect(changeFailedDelivery).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save and send message" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save and send" }));
    expect(await screen.findByText("Saving…")).toBeTruthy();
    await waitFor(() => expect(changeFailedDelivery).toHaveBeenCalledWith(7, expect.objectContaining({ action: "record", reason: "Refused the item", nextStep: "rebook" })));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it("says why when the server refuses", async () => {
    vi.mocked(changeFailedDelivery).mockResolvedValue({ ok: false, reason: "Failed attempt was not found or already changed." });
    render(<FailedDeliveryView order={order} attempts={[]} role="manager" writeOff={none} />);
    fireEvent.click(screen.getByRole("button", { name: "Save and send message" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save and send" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("already changed")));
  });

  it("shows Staff 'Request approval' for a write-off and asks with a reason", async () => {
    vi.mocked(changeFailedDelivery).mockResolvedValue({ ok: false, reason: "Waiting for approval" });
    render(<FailedDeliveryView order={order} attempts={[attempt()]} role="staff" writeOff={none} />);
    expect(screen.queryByRole("button", { name: "Write off…" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Request approval…" }));
    const send = await screen.findByRole("button", { name: "Send request" });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Out of the chiller too long" } });
    fireEvent.click(send);
    await waitFor(() => expect(changeFailedDelivery).toHaveBeenCalledWith(7, { action: "write-off", attemptId: attempt().id }, { reason: "Out of the chiller too long", approvalId: undefined }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it("lets a Manager write off directly and view-only roles do nothing", () => {
    const { unmount } = render(<FailedDeliveryView order={order} attempts={[attempt()]} role="manager" writeOff={none} />);
    expect(screen.getByRole("button", { name: "Write off…" })).toBeTruthy();
    unmount();
    render(<FailedDeliveryView order={order} attempts={[attempt()]} role={null} writeOff={none} />);
    expect(screen.queryByRole("button", { name: "Write off…" })).toBeNull();
    expect(screen.getByText("View only.")).toBeTruthy();
  });

  it("shows Waiting for approval, then the approved write-off to Staff", () => {
    const { unmount } = render(<FailedDeliveryView order={order} attempts={[attempt()]} role="staff" writeOff={{ waiting: true }} />);
    expect(screen.getByText("Waiting for approval")).toBeTruthy();
    unmount();
    render(<FailedDeliveryView order={order} attempts={[attempt()]} role="staff" writeOff={{ waiting: false, approvalId: "22222222-2222-4222-8222-222222222222" }} />);
    expect(screen.getByRole("button", { name: "Write off…" })).toBeTruthy();
  });

  it("shows the Customer's earlier failures and maps storefront rows", () => {
    const rows = [{ id: "a", order_id: 3, reason: "Refused to pay COD", next_step: "rebook", customer_message: "m", staff_name: "S", created_at: new Date("2026-08-01"), disposition: null, disposed_at: null, rebooked_at: null, courier: null }];
    render(<FailedDeliveryView order={order} attempts={toAttempts(rows)} role="staff" writeOff={none} />);
    expect(screen.getByText("1 (Refused to pay COD)")).toBeTruthy();
  });
});

describe("the Failed delivery loading state", () => {
  it("shows the heading and skeleton at once", async () => {
    const { default: Loading } = await import("@/app/(app)/orders/[id]/failed-delivery/loading");
    render(<Loading />);
    expect(screen.getByRole("status", { name: "Loading failed delivery" })).toBeTruthy();
    expect(screen.getByText("Failed delivery")).toBeTruthy();
  });
});

describe("a failed delivery Lalamove reported (owner's decision, 2026-12-06)", () => {
  const reported = (o: Partial<FailedAttempt> = {}) => attempt({ source: "lalamove", reason: "Recipient unreachable", nextStep: "await-customer", staffName: "Lalamove", ...o });
  const fee = { id: "fee-1", orderId: 7, amountInCentavos: 14400, invoiceUrl: "https://checkout-staging.xendit.co/web/inv_1", status: "waiting" as const,
    expiresAt: "2026-12-07T13:00:00.000Z", paidAt: null, requestedByName: "Mario Cruz", createdAt: "2026-12-06T13:00:00.000Z" };
  const report = () => screen.getByRole("region", { name: "Lalamove's report" });

  it("says Lalamove reported it and links the Ticket CREOMS opened", () => {
    render(<FailedDeliveryView order={order} attempts={[reported()]} role="staff" writeOff={none} redelivery={{ fee: null, feeError: null, ticketId: 41 }} />);
    expect(within(report()).getByText(/reported by Lalamove/)).toBeTruthy();
    expect(within(report()).getByRole("link", { name: "TKT-41" }).getAttribute("href")).toBe("/tickets/41");
  });

  it("lets a Manager send the fee only after the goods check, waiting for the server with a spinner", async () => {
    let settle!: (value: { ok: true; fee: typeof fee; replayed: boolean }) => void;
    vi.mocked(sendRedeliveryFee).mockReturnValue(new Promise((resolve) => { settle = resolve; }));
    render(<FailedDeliveryView order={order} attempts={[reported()]} role="manager" writeOff={none} />);
    fireEvent.click(within(report()).getByRole("button", { name: "Send redelivery fee…" }));
    const send = await screen.findByRole("button", { name: "Send pay link" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    expect(await screen.findByText("Sending pay link…")).toBeTruthy();
    expect(sendRedeliveryFee).toHaveBeenCalledWith(7, { goodsChecked: true }, { reason: "", approvalId: undefined });
    settle({ ok: true, fee, replayed: false });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Pay link sent to Ana."));
  });

  it("shows Staff 'Request approval' with a reason, then Waiting for approval", async () => {
    vi.mocked(sendRedeliveryFee).mockResolvedValue({ ok: false, reason: "Waiting for approval" });
    const { unmount } = render(<FailedDeliveryView order={order} attempts={[reported()]} role="staff" writeOff={none} />);
    expect(within(report()).queryByRole("button", { name: "Send redelivery fee…" })).toBeNull();
    fireEvent.click(within(report()).getByRole("button", { name: "Request approval…" }));
    fireEvent.click(screen.getByRole("checkbox"));
    const send = await screen.findByRole("button", { name: "Send request" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "She asked us to deliver it again" } });
    fireEvent.click(send);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Sent to a Manager. The Order shows Waiting for approval."));
    unmount();
    render(<FailedDeliveryView order={order} attempts={[reported()]} role="staff" writeOff={none} feeApproval={{ waiting: true }} />);
    expect(within(report()).getByText("Waiting for approval")).toBeTruthy();
  });

  it("says why when the fee is refused", async () => {
    vi.mocked(sendRedeliveryFee).mockResolvedValue({ ok: false, reason: "A cancellation was already asked for. Decide it in Approvals first." });
    render(<FailedDeliveryView order={order} attempts={[reported()]} role="manager" writeOff={none} />);
    fireEvent.click(within(report()).getByRole("button", { name: "Send redelivery fee…" }));
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Send pay link" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Decide it in Approvals first")));
  });

  it("shows a waiting fee with its pay link and no second Send button", () => {
    render(<FailedDeliveryView order={order} attempts={[reported()]} role="manager" writeOff={none} redelivery={{ fee, feeError: null, ticketId: null }} />);
    expect(within(report()).getByText("Waiting for payment")).toBeTruthy();
    expect(within(report()).getByRole("link", { name: "Open the pay link" }).getAttribute("href")).toBe(fee.invoiceUrl);
    expect(within(report()).queryByRole("button", { name: "Send redelivery fee…" })).toBeNull();
  });

  it("offers Book Lalamove now once paid, waiting for Lalamove", async () => {
    vi.mocked(rebookLalamove).mockResolvedValue({ ok: true, shareLink: "https://share.lalamove.com/2", priceInCentavos: 15000 });
    render(<FailedDeliveryView order={order} attempts={[reported({ nextStep: "rebook" })]} role="staff" writeOff={none}
      redelivery={{ fee: { ...fee, status: "paid", paidAt: "2026-12-06T14:00:00.000Z" }, feeError: null, ticketId: null }} />);
    expect(within(report()).getByText("Paid")).toBeTruthy();
    fireEvent.click(within(report()).getByRole("button", { name: "Book Lalamove now" }));
    fireEvent.click(await screen.findByRole("button", { name: "Book Lalamove" }));
    expect(await screen.findByText("Booking Lalamove…")).toBeTruthy();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Lalamove booked. Order #7 is out for delivery again."));
    expect(rebookLalamove).toHaveBeenCalledWith(7);
  });

  it("maps the storefront's source and await-customer step", () => {
    const [mapped] = toAttempts([{ id: "a", order_id: 7, reason: "Recipient unreachable", next_step: "await-customer", source: "lalamove", customer_message: "m", staff_name: "Lalamove", created_at: new Date("2026-12-06"), disposition: null, disposed_at: null, rebooked_at: null, courier: null }]);
    expect(mapped).toMatchObject({ nextStep: "await-customer", source: "lalamove" });
  });
});

