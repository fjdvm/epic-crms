// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApprovalView } from "@/features/approvals/view";
import { ReturnDetailView } from "@/features/returns/return-detail";
import type { ReturnDetail } from "@/features/returns/returns";

const { refresh, toast } = vi.hoisted(() => ({ refresh: vi.fn(), toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/features/returns/actions", () => ({
  approveReturn: vi.fn(), declineReturn: vi.fn(), markReturnGoodsReceived: vi.fn(), changeRefundDestination: vi.fn(),
  inspectReturn: vi.fn(), writeOffReturn: vi.fn(),
}));
// The IMS lot check streams in from the server; here the lot codes render as they do before it answers.
vi.mock("@/features/returns/return-lots-section", async () => {
  const { ReturnLots } = await import("@/features/returns/return-lots");
  return { ReturnLotsSection: (props: Parameters<typeof ReturnLots>[0]) => <ReturnLots {...props} checks={undefined} /> };
});
vi.mock("@/features/returns/lot-actions", () => ({ changeLotCode: vi.fn(), retryReturnWriteOff: vi.fn() }));
vi.mock("@/features/returns/xendit-refund-actions", () => ({ refundReturnThroughXendit: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const detail = (overrides: Partial<ReturnDetail> = {}): ReturnDetail => ({
  replacedAt: null, videoFileId: null, refundProofFileId: null, refundWindowExtendedAt: null, replacementOrderId: null, refundDestination: null, refundDestinationLocked: false,
  orderDeliveryFee: 0, deliveryFeeRefunded: 0, deliveryFeeRefundable: false, preferredResolution: "refund", finalResolution: "refund", id: 15, number: "RMA-15", orderId: 1042,
  customer: { id: "c1", name: "Maria Santos" }, status: "goods received", requestedAt: new Date("2026-10-20T00:00:00Z"), amount: 21_900,
  items: [{ orderLineId: 1, product: "Smooth tub", size: "250g", quantity: 2, price: 10_950 }], reason: "damaged", note: "", goodsRequired: true, declineReason: null,
  refundedAt: null, orderStatus: "delivered", paymentMethod: "gcash", deliveredAt: new Date("2026-10-19T00:00:00Z"), deliveryPhotoFileId: null, deliveryPhotoRemovedAt: null,
  refundWindowEndsAt: null, images: [], history: [{ status: "requested", actor: { type: "customer", id: "c1", name: "Maria Santos" }, at: new Date("2026-10-20T01:00:00Z"), note: null }],
  ...overrides,
});
const approvedRefund = { id: "req-1", action: "return.refund", targetId: "15", status: "approved" } as ApprovalView;

describe("the Return's labels", () => {
  it("shows the five labels over the stored statuses", () => {
    for (const [status, goodsRequired, label] of [["requested", null, "Pending Review"], ["declined", null, "Rejected"], ["approved", true, "Awaiting Return"], ["goods received", true, "Returned"], ["refunded", true, "Refunded"]] as const) {
      const { unmount } = render(<ReturnDetailView detail={detail({ status, goodsRequired })} imageUrls={[]} />);
      expect(screen.getByRole("heading", { name: "RMA-15" }).parentElement!.textContent).toContain(label);
      unmount();
    }
  });
});

describe("the refund is sent through Xendit only (owner's decision, 2026-12-02)", () => {
  it("offers Refund through Xendit as the one solid refund button, and no hand-refund steps", () => {
    render(<ReturnDetailView detail={detail({ items: [{ orderLineId: 1, product: "Smooth tub", size: "250g", quantity: 2, price: 10_950, condition: "sellable" }] })} imageUrls={[]} role="manager" />);
    expect(screen.getByRole("button", { name: "Refund through Xendit" }).className).toContain("bg-primary");
    for (const name of ["Save refund proof", "Replace refund proof", "Mark refunded"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Refund proof" })).toBeNull();
  });

  it("lets Staff carry out an approved refund through Xendit, with no proof to save", () => {
    render(<ReturnDetailView detail={detail({ status: "approved", goodsRequired: false })} imageUrls={[]} role="staff" requests={[approvedRefund]} />);
    expect(screen.getByRole("button", { name: "Refund through Xendit" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save refund proof" })).toBeNull();
  });
});

describe("the recorded refund on the Return", () => {
  it("shows the amount, method, date and reference once Refunded", () => {
    render(<ReturnDetailView detail={detail({ status: "refunded", refundRecord: { amountInCentavos: 21_900, method: "bank-transfer", refundedOn: "2026-10-22", reference: "BPI-77821" } })} imageUrls={[]} />);
    const card = within(screen.getByRole("heading", { name: "Refund sent" }).closest("section")!);
    expect(card.getByText("₱219.00")).toBeTruthy();
    expect(card.getByText("Bank transfer")).toBeTruthy();
    expect(card.getByText("BPI-77821")).toBeTruthy();
    expect(card.getByText(/Oct/)).toBeTruthy();
  });

  it("keeps the proof of a refund recorded by hand before Xendit, inside the Refund sent card", () => {
    render(<ReturnDetailView detail={detail({ status: "refunded", refundProofFileId: "f1", refundRecord: { amountInCentavos: 21_900, method: "gcash", refundedOn: "2026-10-22", reference: "GC-1" } })} imageUrls={[]} refundProofUrl="https://files/proof.png" />);
    const card = within(screen.getByRole("heading", { name: "Refund sent" }).closest("section")!);
    expect(card.getByRole("img", { name: "Refund proof for RMA-15" })).toBeTruthy();
  });

  it("shows no card for a refund made before these details existed", () => {
    render(<ReturnDetailView detail={detail({ status: "refunded" })} imageUrls={[]} />);
    expect(screen.queryByRole("heading", { name: "Refund sent" })).toBeNull();
  });
});
