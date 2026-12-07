// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { toAttempts, type FailedAttempt } from "@/features/orders/failed-delivery";
import { changeFailedDelivery, rebookLalamove } from "@/features/orders/failed-delivery-actions";
import { FailedDeliveryFlagBadge } from "@/features/orders/failed-delivery-flag-badge";
import type { CancellationState } from "@/features/orders/cancellation-state";
import { FailedDeliveryView } from "@/features/orders/failed-delivery-view";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, back: vi.fn() }), useParams: () => ({ id: "1042" }) }));
vi.mock("@/features/orders/failed-delivery-actions", () => ({ changeFailedDelivery: vi.fn(), rebookLalamove: vi.fn() }));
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
  it("changes the reason at once and records it only after Staff confirm, waiting for the server; the cancellation goes to a Manager", async () => {
    vi.mocked(changeFailedDelivery).mockResolvedValue({ ok: true, attemptId: "x" });
    render(<FailedDeliveryView order={order} attempts={[]} role="staff" writeOff={none} />);
    // No redelivery (owner's decision, 2026-12-07): there is no "What do we do now?" choice.
    expect(screen.queryByText("What do we do now?")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Refused the item" }));
    expect(screen.getByRole("radio", { name: "Refused the item" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("failed-next-step").textContent).toContain("waits for a Manager in Approvals. The refund keeps the delivery fee");
    expect((screen.getByLabelText(/Message to Ana/) as HTMLTextAreaElement).value).toContain("order again");
    expect(changeFailedDelivery).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save and send message" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save and send" }));
    expect(await screen.findByText("Saving…")).toBeTruthy();
    await waitFor(() => expect(changeFailedDelivery).toHaveBeenCalledWith(7, expect.objectContaining({ action: "record", reason: "Refused the item", nextStep: "request-cancellation" })));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Failed delivery saved. The cancellation is waiting for a Manager, and Ana was sent the message."));
  });

  it("offers Recipient unreachable, refunds damage in full, and always sends the cancellation (no rebook choice)", async () => {
    vi.mocked(changeFailedDelivery).mockResolvedValue({ ok: true, attemptId: "x" });
    render(<FailedDeliveryView order={order} attempts={[]} role="staff" writeOff={none} />);
    expect(screen.getByRole("radio", { name: "Recipient unreachable" })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "Refused to pay COD" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "No rider found" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Damaged in transit" }));
    expect(screen.getByTestId("failed-next-step").textContent).toContain("The refund is in full.");
    fireEvent.click(screen.getByRole("button", { name: "Save and send message" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save and send" }));
    await waitFor(() => expect(changeFailedDelivery).toHaveBeenCalledWith(7, expect.objectContaining({ reason: "Damaged in transit", nextStep: "request-cancellation" })));
  });

  it("says Recipient unreachable waits for the Customer: no cancellation in the next step, the confirm or the success message", async () => {
    vi.mocked(changeFailedDelivery).mockResolvedValue({ ok: true, attemptId: "x" });
    render(<FailedDeliveryView order={order} attempts={[]} role="staff" writeOff={none} />);
    fireEvent.click(screen.getByRole("radio", { name: "Recipient unreachable" }));
    expect(screen.getByTestId("failed-next-step").textContent).toBe("Next step: waiting for the Customer's refund request or Ticket. Nothing is cancelled or refunded.");
    fireEvent.click(screen.getByRole("button", { name: "Save and send message" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/Nothing is cancelled or refunded: it waits for Ana's refund request or Ticket/)).toBeTruthy();
    expect(within(dialog).queryByText(/goes to a Manager/)).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save and send" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Failed delivery saved. Ana was sent the message; nothing is cancelled until they ask for a refund."));
  });

  it("puts the unreachable message in the box when that reason is picked, and keeps Staff's own edit", () => {
    render(<FailedDeliveryView order={order} attempts={[]} role="staff" writeOff={none} />);
    const box = () => screen.getByLabelText(/Message to Ana/) as HTMLTextAreaElement;
    fireEvent.click(screen.getByRole("radio", { name: "Customer not home" }));
    expect(box().value).toContain("cancel it and refund");
    fireEvent.click(screen.getByRole("radio", { name: "Recipient unreachable" }));
    expect(box().value).toContain("nothing has been refunded yet");
    expect(box().value).toContain("request a refund or raise a ticket");
    fireEvent.click(screen.getByRole("radio", { name: "Damaged in transit" }));
    expect(box().value).toContain("cancel it and refund");
    fireEvent.change(box(), { target: { value: "My own words" } });
    fireEvent.click(screen.getByRole("radio", { name: "Recipient unreachable" }));
    expect(box().value).toBe("My own words");
  });

  it("says under the message when it is too long, keeps Save and send off, and clears it once shortened", async () => {
    render(<FailedDeliveryView order={order} attempts={[]} role="staff" writeOff={none} />);
    const box = screen.getByLabelText(/Message to Ana/) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "m".repeat(1001) } });
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(box.getAttribute("aria-describedby")!)?.textContent).toBe("Keep the message to the Customer to 1,000 characters or fewer.");
    fireEvent.click(screen.getByRole("button", { name: "Save and send message" }));
    expect(((await screen.findByRole("button", { name: "Save and send" })) as HTMLButtonElement).disabled).toBe(true);
    expect(changeFailedDelivery).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fireEvent.change(box, { target: { value: "We will be in touch." } });
    expect(box.getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByText("Keep the message to the Customer to 1,000 characters or fewer.")).toBeNull();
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

describe("the next step: cancellation waiting for a Manager (owner's decision, 2026-12-07)", () => {
  const reported = (o: Partial<FailedAttempt> = {}) => attempt({ source: "lalamove", reason: "Recipient unreachable", nextStep: "request-cancellation", staffName: "Lalamove", ...o });
  const waiting: CancellationState = {
    requestId: "33333333-3333-4333-8333-333333333333", status: "waiting-manager", reason: "The delivery failed: Recipient unreachable.", declineReason: null,
    stockOutcome: null, refundMethod: null, requestedBy: "Lalamove", feeKept: { reason: "Recipient unreachable", amount: 12_000 }, refundAmount: 67_800,
  };
  const report = () => screen.getByRole("region", { name: "Lalamove's report" });

  it("says Lalamove reported it and links the Ticket CREOMS opened", () => {
    render(<FailedDeliveryView order={order} attempts={[reported()]} role="staff" writeOff={none} extras={{ ticketId: 41, oldFees: [] }} />);
    expect(within(report()).getByText(/reported by Lalamove/)).toBeTruthy();
    expect(within(report()).getByRole("link", { name: "TKT-41" }).getAttribute("href")).toBe("/tickets/41");
  });

  it("links a Manager to the Approval, with the kept fee, and offers no redelivery fee or rebook", () => {
    render(<FailedDeliveryView order={order} attempts={[reported()]} role="manager" writeOff={none} cancellation={waiting} />);
    const link = screen.getByTestId("cancellation-link");
    expect(link.textContent).toBe("Cancellation waiting for a Manager");
    expect(link.getAttribute("href")).toBe("/approvals?type=cancellation");
    expect(screen.getByText(/keeps the ₱120.00 delivery fee \(Recipient unreachable\)/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /redelivery fee/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Book Lalamove now" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Book another courier…" })).toBeNull();
  });

  it("waits for the Customer after an unreachable attempt with no cancellation, then shows the cancellation's own status", () => {
    const unreachable = reported({ source: "staff", staffName: "Sam" });
    const first = render(<FailedDeliveryView order={order} attempts={[unreachable]} role="manager" writeOff={none} cancellation={null} />);
    expect(screen.getByTestId("cancellation-link").textContent).toBe("Waiting for the Customer: refund request or Ticket");
    const outcome = () => screen.getByRole("region", { name: "Outcome" });
    expect(within(outcome()).getByText(/Next step: waiting for the Customer's refund request or Ticket\. Nothing is cancelled or refunded\./)).toBeTruthy();
    expect(within(outcome()).queryByText(/cancel and refund the Order/)).toBeNull();
    expect(within(outcome()).queryByText(/a Manager settles the cancellation/)).toBeNull();
    first.unmount();
    render(<FailedDeliveryView order={order} attempts={[unreachable]} role="manager" writeOff={none} cancellation={waiting} />);
    expect(screen.getByTestId("cancellation-link").textContent).toBe("Cancellation waiting for a Manager");
    expect(within(outcome()).getByText(/cancel and refund the Order/)).toBeTruthy();
  });

  it("links Staff to the Order, since Staff never open Approvals", () => {
    render(<FailedDeliveryView order={order} attempts={[reported({ source: "staff", reason: "Damaged in transit", staffName: "Sam" })]} role="staff" writeOff={none} cancellation={{ ...waiting, feeKept: null }} />);
    expect(screen.getByTestId("cancellation-link").getAttribute("href")).toBe("/orders/7");
    expect(screen.getByText(/The refund is in full\./)).toBeTruthy();
  });

  it("offers Book Lalamove now only for an older attempt set to rebook, waiting for Lalamove", async () => {
    vi.mocked(rebookLalamove).mockResolvedValue({ ok: true, shareLink: "https://share.lalamove.com/2", priceInCentavos: 15000 });
    render(<FailedDeliveryView order={order} attempts={[attempt({ nextStep: "rebook" })]} role="staff" writeOff={none} />);
    expect(screen.queryByTestId("cancellation-link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Book Lalamove now" }));
    fireEvent.click(await screen.findByRole("button", { name: "Book Lalamove" }));
    expect(await screen.findByText("Booking Lalamove…")).toBeTruthy();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Lalamove booked. Order #7 is out for delivery again."));
    expect(rebookLalamove).toHaveBeenCalledWith(7);
  });

  it("keeps old redelivery fees readable, and flags one paid after redelivery ended for a Manager", () => {
    const oldFee = { id: "fee-1", amountInCentavos: 14400, status: "paid" as const, paidAt: "2026-12-08T02:00:00.000Z", expiresAt: "2026-12-07T13:00:00.000Z", requestedByName: "Mario Cruz", needsManagerReview: true };
    render(<FailedDeliveryView order={order} attempts={[reported({ nextStep: "await-customer" })]} role="manager" writeOff={none} cancellation={waiting} extras={{ ticketId: null, oldFees: [oldFee] }} />);
    const fees = screen.getByRole("region", { name: "Earlier redelivery fees" });
    expect(within(fees).getByText("₱144.00")).toBeTruthy();
    expect(within(fees).getByTestId("old-fee-review").textContent).toContain("A Manager must review it and refund it");
  });

  it("maps the storefront's source and an old await-customer step", () => {
    const [mapped] = toAttempts([{ id: "a", order_id: 7, reason: "Recipient unreachable", next_step: "await-customer", source: "lalamove", customer_message: "m", staff_name: "Lalamove", created_at: new Date("2026-12-06"), disposition: null, disposed_at: null, rebooked_at: null, courier: null }]);
    expect(mapped).toMatchObject({ nextStep: "await-customer", source: "lalamove" });
  });
});

describe("the failed-delivery flag badge", () => {
  it("names the reason and the Order, and shows nothing without a flag", () => {
    const { container, rerender } = render(<FailedDeliveryFlagBadge flag={{ orderId: 12, reason: "Customer not home", at: "2026-12-07T02:00:00.000Z" }} />);
    expect(screen.getByTestId("failed-delivery-flag").textContent).toBe("Earlier failed delivery: Customer not home on Order #12");
    rerender(<FailedDeliveryFlagBadge flag={null} />);
    expect(container.textContent).toBe("");
  });
});
