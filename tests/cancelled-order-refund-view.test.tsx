// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/features/orders/actions", () => ({ cancelOrder: vi.fn(), quoteDeliveryFee: vi.fn(), rejectOrder: vi.fn() }));
vi.mock("@/features/orders/refund-actions", () => ({ markRefunded: vi.fn(), restartCancelledOrderRefund: vi.fn() }));
vi.mock("@/features/files/client", () => ({ uploadFile: vi.fn(async () => ({ ok: true, reference: "proof-ref" })) }));

import { OrdersActions } from "@/features/orders/orders-actions";
import { markRefunded } from "@/features/orders/refund-actions";
import type { OrderDetail } from "@/features/orders/orders";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const order = (refund: OrderDetail["cancellationRefund"]) => ({
  id: 7, status: "cancelled", paidAt: new Date(), paymentMethod: "gcash", cancellationRefund: refund,
} as unknown as OrderDetail);
const pending = { id: "ref_abc", rail: "manual", status: "pending" as const, amount: 35_500, failureReason: null,
  account: { method: "gcash" as const, accountName: "Maria Santos", accountNumber: "09171234567", bankName: null, source: "contact-number" as const }, reference: null };

describe("a cancelled paid Order's refund, sent by hand (2026-12-13)", () => {
  it("a Manager marks it Refunded with the amount, reference number and screenshot, sent to the account shown in full", async () => {
    vi.mocked(markRefunded).mockResolvedValue({ ok: true } as never);
    render(<OrdersActions order={order(pending)} role="manager" />);
    expect(screen.getByRole("note", { name: "Refund" }).textContent).toContain("approved, waiting for a Manager to send it by hand");
    fireEvent.click(screen.getByRole("button", { name: "Refunded…" }));
    const dialog = within(screen.getByRole("alertdialog"));
    expect(dialog.getByText("GCash 09171234567")).toBeTruthy();
    fireEvent.change(dialog.getByLabelText(/Amount sent/), { target: { value: "355" } });
    fireEvent.change(dialog.getByLabelText(/Reference number/), { target: { value: "GC-123456" } });
    fireEvent.change(dialog.getByLabelText("Transfer screenshot"), { target: { files: [new File(["x"], "p.png", { type: "image/png" })] } });
    fireEvent.click(dialog.getByRole("button", { name: "Mark refunded" }));
    await waitFor(() => expect(markRefunded).toHaveBeenCalledWith("ref_abc", { amount: "355", reference: "GC-123456", proof: "proof-ref" }, "Orders"));
  });

  it("Staff see where it stands but never mark it Refunded", () => {
    render(<OrdersActions order={order(pending)} role="staff" />);
    expect(screen.queryByRole("button", { name: "Refunded…" })).toBeNull();
  });

  it("once Refunded, it shows the reference number and offers nothing", () => {
    render(<OrdersActions order={order({ ...pending, status: "manual-done", reference: "GC-123456" })} role="manager" />);
    expect(screen.getByRole("note", { name: "Refund" }).textContent).toContain("sent by hand. Reference GC-123456.");
    expect(screen.queryByRole("button", { name: "Refunded…" })).toBeNull();
  });
});
