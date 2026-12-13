// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ReturnActions } from "@/features/returns/return-actions";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ReturnDetailView } from "@/features/returns/return-detail";
import type { ReturnDetail } from "@/features/returns/returns";

const { refresh, toast } = vi.hoisted(() => ({
  refresh: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/features/files/client", () => ({ uploadFile: vi.fn(async () => ({ ok: true, reference: "confirmed-image" })) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/features/returns/actions", () => ({
  approveReturn: vi.fn(),
  declineReturn: vi.fn(),
  decideReturn: vi.fn(),
  requestReturnDecision: vi.fn(),
  markReturnGoodsReceived: vi.fn(),
  changeRefundDestination: vi.fn(),
  inspectReturn: vi.fn(),
  writeOffReturn: vi.fn(),
}));
// The IMS lot check streams in from the server; here the lot codes render as they do before it answers.
vi.mock("@/features/returns/return-lots-section", async () => {
  const { ReturnLots } = await import("@/features/returns/return-lots");
  return { ReturnLotsSection: (props: Parameters<typeof ReturnLots>[0]) => <ReturnLots {...props} checks={undefined} /> };
});
vi.mock("@/features/returns/lot-actions", () => ({ retryReturnWriteOff: vi.fn() }));
vi.mock("@/features/returns/refund-return-actions", () => ({ refundReturn: vi.fn(), refundReturnByHand: vi.fn() }));
vi.mock("@/features/orders/actions", () => ({ resendStatusEmail: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { resendStatusEmail } from "@/features/orders/actions";
import { refundReturnByHand } from "@/features/returns/refund-return-actions";
import { approveReturn, changeRefundDestination, declineReturn, decideReturn, markReturnGoodsReceived } from "@/features/returns/actions";
import { selectOption } from "./select-option";

/** Every button except the Back navigation, which is not an action. */
const NAV = new Set(["Orders", "Returns", "Tickets"]);
const actionButtons = () => screen.queryAllByRole("button").filter((b) => !NAV.has(b.textContent ?? "") && !b.getAttribute("aria-label")?.startsWith("Zoom "));


beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const detail = (overrides: Partial<ReturnDetail> = {}): ReturnDetail => ({
  replacedAt: null, videoFileId: null, refundProofFileId: null, refundWindowExtendedAt: null, replacementOrderId: null, refundDestination: null, refundDestinationLocked: false, orderDeliveryFee: 0, deliveryFeeRefunded: 0, deliveryFeeRefundable: false,
  preferredResolution: "refund", finalResolution: null,
  id: 15,
  number: "RMA-15",
  orderId: 1042,
  customer: { id: "c1", name: "Maria Santos" },
  status: "requested",
  requestedAt: new Date("2026-10-20T00:00:00Z"),
  amount: 21_900,
  items: [{ orderLineId: 1, product: "Smooth tub", size: "250g", quantity: 2, price: 10_950 }],
  reason: "damaged",
  note: "Lid was cracked on arrival",
  goodsRequired: null,
  declineReason: null,
  refundedAt: null,
  orderStatus: "delivered",
  paymentMethod: "gcash",
  deliveredAt: new Date("2026-10-19T00:00:00Z"),
  deliveryPhotoFileId: "photo-1",
  deliveryPhotoRemovedAt: null,
  refundWindowEndsAt: null,
  images: [{ fileId: "img-1", position: 0 }],
  history: [
    { status: "requested", actor: { type: "customer", id: "c1", name: "Maria Santos" }, at: new Date("2026-10-20T01:00:00Z"), note: null },
  ],
  ...overrides,
});

const view = (
  d: ReturnDetail,
  urls: (string | null)[] = ["https://files/img-1"],
  photo: string | null | undefined = "https://files/photo-1",
  extra: { videoUrl?: string | null; refundProofUrl?: string | null } = {},
) => render(<ReturnDetailView detail={d} imageUrls={urls} deliveryPhotoUrl={photo} {...extra} />);


const buttons = () => actionButtons().map((b) => b.textContent);

describe("the Return detail", () => {
  it("says the Delivery photo was removed, and No photo when the Order never had one", () => {
    const { unmount } = render(
      <ReturnDetailView detail={detail({ deliveryPhotoFileId: null, deliveryPhotoRemovedAt: new Date("2026-10-30T00:00:00Z") })} imageUrls={[]} />,
    );
    expect(screen.getByText("The Delivery photo was removed.")).toBeTruthy();
    expect(screen.queryByText("No photo")).toBeNull();
    unmount();

    render(<ReturnDetailView detail={detail({ deliveryPhotoFileId: null })} imageUrls={[]} />);
    expect(screen.getByText("No photo")).toBeTruthy();
    expect(screen.queryByText("The Delivery photo was removed.")).toBeNull();
  });

  it("shows the reason, note, items, amount, images, payment method and Delivery photo", () => {
    view(detail());

    expect(screen.getByRole("heading", { name: "RMA-15" })).toBeTruthy();
    expect(screen.getByText("Damaged")).toBeTruthy();
    expect(screen.getByText("Lid was cracked on arrival")).toBeTruthy();
    expect(screen.getByText("Smooth tub")).toBeTruthy();
    expect(screen.getAllByText("₱219.00")).toHaveLength(2); // Items and the refund amount: no Delivery fee was refunded
    expect(screen.getByText("GCash")).toBeTruthy();
    expect(screen.getByAltText("Defect image 1 for RMA-15").getAttribute("src")).toBe("https://files/img-1");
    expect(screen.getByAltText("Delivery photo for Order #1042").getAttribute("src")).toBe("https://files/photo-1");
  });

  it("says an image could not be loaded instead of leaving a gap", () => {
    view(detail(), [null], null);

    expect(screen.getAllByText(/could not be loaded/)).toHaveLength(2);
  });

  it("shows who did each step and when", () => {
    view(
      detail({
        status: "approved",
        goodsRequired: true,
        history: [
          { status: "requested", actor: { type: "customer", id: "c1", name: "Maria Santos" }, at: new Date("2026-10-20T01:00:00Z"), note: null },
          { status: "approved", actor: { type: "staff", id: "ana", name: "Ana Reyes" }, at: new Date("2026-10-21T02:30:00Z"), note: null },
        ],
      }),
    );

    expect(screen.getByText(/Ana Reyes · 21 Oct 2026, 10:30\sam/i)).toBeTruthy();
    expect(screen.getByText(/Maria Santos \(Customer\) · 20 Oct 2026, 9:00\sam/i)).toBeTruthy();
  });

  it.each([
    ["requested", null, ["Decide request"]],
    ["approved", true, ["Mark goods received"]],
    ["approved", false, ["Refunded…"]],
    ["goods received", true, ["Refunded…", "Save inspection"]],
    ["refunded", true, []],
    ["replaced", true, []],
    ["declined", null, []],
    ["cancelled", null, []],
  ] as const)("offers only the allowed actions for %s (goods required: %s)", (status, goodsRequired, expected) => {
    view(detail({ status, goodsRequired, finalResolution: status === "requested" ? null : "refund" }));

    expect(buttons()).toEqual(expected);
  });

  it("offers no step on an old Return approved for a replacement (refund-only since 2026-12-06)", () => {
    view(detail({ status: "approved", goodsRequired: false, finalResolution: "replacement" }));
    expect(buttons()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Send replacement" })).toBeNull();
  });

  const resolution = () => screen.getByText("Resolution").nextElementSibling?.textContent;

  it("shows Refund until decided, whatever an older request preferred, and the decision once made", () => {
    view(detail({ preferredResolution: "replacement" }));
    expect(resolution()).toBe("Refund");
    cleanup();

    view(detail({ status: "approved", goodsRequired: false, preferredResolution: "replacement", finalResolution: "refund" }));
    expect(resolution()).toBe("Refund");
    cleanup();

    view(detail({ status: "replaced", goodsRequired: false, preferredResolution: "replacement", finalResolution: "replacement" }));
    expect(resolution()).toBe("Replacement");
  });

  it("says in the Reason card whether the Return was requested within the Refund window", () => {
    view(detail({ refundWindowEndsAt: new Date("2026-10-21T00:00:00Z") }));
    expect(screen.getByText("Refund window").nextElementSibling?.textContent).toMatch(/^✓ Requested within it · until 21 Oct 2026, 8:00\sam$/i);
    cleanup();

    view(detail({ refundWindowEndsAt: new Date("2026-10-19T12:00:00Z") }));
    expect(screen.getByText("Refund window").nextElementSibling?.textContent).toMatch(/^✗ Requested after it closed/);
    cleanup();

    view(detail());
    expect(screen.getByText("Refund window").nextElementSibling?.textContent).toBe("No delivery, so no window");
  });

  it("shows the evidence video, or says there is none", () => {
    const { container } = view(detail({ videoFileId: "vid-1" }), undefined, undefined, { videoUrl: "https://files/vid-1" });

    expect(container.querySelector("video")?.getAttribute("src")).toBe("https://files/vid-1");
    cleanup();

    view(detail());
    expect(screen.getByText("No video.")).toBeTruthy();
  });

  it("says a video that could not be reached could not be loaded", () => {
    view(detail({ videoFileId: "vid-1" }), undefined, undefined, { videoUrl: null });

    expect(screen.getByText(/The video could not be loaded/)).toBeTruthy();
  });

  it("shows the refund proof once refunded, and nothing before", () => {
    view(detail({ status: "refunded", finalResolution: "refund", refundProofFileId: "proof-1" }), undefined, undefined, {
      refundProofUrl: "https://files/proof-1",
    });

    expect(screen.getByAltText("Refund proof for RMA-15").getAttribute("src")).toBe("https://files/proof-1");
    cleanup();

    view(detail());
    expect(screen.queryByRole("heading", { name: "Refund sent" })).toBeNull();
  });

  it("shows a decline reason on a declined Return", () => {
    view(detail({ status: "declined", declineReason: "Photos show normal wear" }));

    expect(screen.getByText("Declined: Photos show normal wear")).toBeTruthy();
  });

  it("says a Return the Lot check rejected was rejected automatically, by the Lot check (owner's decision, 2026-12-08)", () => {
    const reason = "We could not match the lot code you entered to the product you received. Halaya: lot code NOPE-1 is not in our records.";
    view(detail({ status: "declined", declineReason: reason, history: [
      { status: "requested", actor: { type: "customer", id: "c1", name: "Maria Santos" }, at: new Date("2026-12-08T01:00:00Z"), note: null },
      { status: "declined", actor: { type: "system", id: "lot-check", name: "Lot check" }, at: new Date("2026-12-08T01:00:05Z"), note: reason },
    ] }));

    expect(screen.getByText(`Rejected automatically by the Lot check: ${reason}`)).toBeTruthy();
    expect(screen.getByText(/Lot check \(automatic\)/)).toBeTruthy();
  });
});

describe("the Return detail layout", () => {
  const column = (name: string) => screen.getByRole("region", { name });
  const headings = (name: string) => within(column(name)).queryAllByRole("heading", { level: 2 }).map((h) => h.textContent);

  it("splits the cards into two columns that each scroll on their own", () => {
    view(detail());

    expect(headings("Return and goods")).toEqual(["Items", "Reason", "Evidence"]);
    expect(headings("Order and history")).toEqual(["Lot codes", "Order", "Refund destination", "History"]);
    for (const name of ["Return and goods", "Order and history"]) {
      expect(column(name).className).toContain("overflow-y-auto");
      // The scrollbar keeps its own gutter, off the cards' right edge.
      expect(column(name).className).toContain("[scrollbar-gutter:stable]");
      expect(column(name).tabIndex).toBe(0);
    }
  });

  it("lists each item once: the inspection is a Condition column in the Items table", () => {
    view(detail({ status: "goods received", goodsRequired: true, finalResolution: "refund" }));

    expect(headings("Return and goods")).toEqual(["Items", "Reason", "Evidence"]);
    expect(screen.getAllByText("Smooth tub")).toHaveLength(1);
    const items = within(screen.getByRole("heading", { name: "Items" }).closest("section")!);
    expect(items.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Product", "Size", "Qty", "Price", "Condition"]);
    expect(items.getByRole("group", { name: "Condition of Smooth tub" })).toBeTruthy();
  });

  it("shows no Condition column before the goods are back", () => {
    view(detail({ status: "approved", goodsRequired: true, finalResolution: "refund" }));

    const items = within(screen.getByRole("heading", { name: "Items" }).closest("section")!);
    expect(items.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Product", "Size", "Qty", "Price"]);
  });

  it("puts a refund sent by hand before Xendit, with its proof, under the goods", () => {
    view(detail({ status: "refunded", goodsRequired: true, finalResolution: "refund", refundProofFileId: "proof-1" }), undefined, undefined, { refundProofUrl: "https://files/proof-1" });

    expect(headings("Return and goods")).toEqual(["Items", "Reason", "Evidence", "Refund sent"]);
  });

  it("shows the defect images, video and Delivery photo side by side as Evidence tiles", () => {
    view(detail({ videoFileId: "vid-1" }), undefined, undefined, { videoUrl: "https://files/vid-1" });

    const evidence = within(screen.getByRole("heading", { name: "Evidence" }).closest("section")!);
    const tiles = evidence.getAllByRole("figure").map((tile) => tile.querySelector("figcaption")?.textContent);
    expect(tiles.slice(-2)).toEqual(["Video", "Delivery photo"]);
    expect(tiles[0]).toMatch(/^Defect image/);
  });
});

describe("deciding a Return", () => {
  const open = (overrides: Partial<ReturnDetail> = {}) => {
    render(<ReturnDetailView detail={detail(overrides)} imageUrls={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Decide request" }));

    return screen.getByRole("alertdialog");
  };
  const confirm = (dialog: HTMLElement, name: RegExp) => within(dialog).getByRole("button", { name }) as HTMLButtonElement;

  it("approves a refund with nothing to send back: there is no goods question (2026-12-06)", async () => {
    vi.mocked(decideReturn).mockResolvedValue({ ok: true, return: { id: 15, status: "approved" } });
    const dialog = open();

    expect(within(dialog).queryByText(/Must the goods come back/)).toBeNull();
    expect(confirm(dialog, /Approve refund/).disabled).toBe(false);
    fireEvent.click(confirm(dialog, /Approve refund/));

    await waitFor(() => expect(decideReturn).toHaveBeenCalledWith(15, { outcome: "refund", goodsRequired: false }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("RMA-15 approved."));
  });

  it("offers only Reject and Refund, starting on Refund, even when the Customer preferred a replacement", () => {
    const dialog = open({ preferredResolution: "replacement" });

    expect((within(dialog).getByLabelText(/^Refund/) as HTMLInputElement).checked).toBe(true);
    expect(within(dialog).getByLabelText(/^Reject/)).toBeTruthy();
    expect(within(dialog).queryByLabelText(/^Replacement/i)).toBeNull();
    expect(within(dialog).getByText("Replacements are not offered. A Customer who wants a new one places a new Order.")).toBeTruthy();
  });

  it("rejects only with a listed reason, which is what the Customer sees", async () => {
    vi.mocked(decideReturn).mockResolvedValue({ ok: true, return: { id: 15, status: "declined" } });
    const dialog = open();

    fireEvent.click(within(dialog).getByLabelText(/^reject/i));
    const reject = confirm(dialog, /Reject request/);
    expect(reject.disabled).toBe(true);
    fireEvent.click(within(dialog).getByLabelText("It was requested after the 24-hour window"));
    expect(reject.disabled).toBe(false);
    fireEvent.click(reject);

    await waitFor(() => expect(decideReturn).toHaveBeenCalledWith(15, { outcome: "reject", reason: "It was requested after the 24-hour window" }));
    expect(approveReturn).not.toHaveBeenCalled();
    expect(declineReturn).not.toHaveBeenCalled();
  });

  it("asks for the reason in words when Other is picked", async () => {
    vi.mocked(decideReturn).mockResolvedValue({ ok: true, return: { id: 15, status: "declined" } });
    const dialog = open();

    fireEvent.click(within(dialog).getByLabelText(/^reject/i));
    expect(within(dialog).queryByLabelText(/What is the reason/)).toBeNull();
    fireEvent.click(within(dialog).getByLabelText("Other"));
    const reject = confirm(dialog, /Reject request/);
    const other = within(dialog).getByLabelText(/What is the reason/);
    expect(reject.disabled).toBe(true);
    fireEvent.change(other, { target: { value: "   " } });
    expect(reject.disabled).toBe(true);
    fireEvent.change(other, { target: { value: "  The item was opened and used  " } });
    fireEvent.click(reject);

    await waitFor(() => expect(decideReturn).toHaveBeenCalledWith(15, { outcome: "reject", reason: "The item was opened and used" }));
  });

  it("shows what Staff checked when they asked", () => {
    render(<ReturnDetailView detail={detail()} imageUrls={[]} requests={[{ id: "r1", action: "return.decide", targetId: "15", amountInCentavos: 0, limitInCentavos: 0,
      reason: "Seal is broken in the photo", requesterId: "ana", requesterName: "Ana Reyes", status: "waiting-manager", requestedAt: new Date().toISOString(),
      managerName: null, ceoName: null, declineReason: null, check: { inWindow: true, photoSupportsReason: true } }]} />);
    expect(screen.getByText("Ana Reyes asked you to decide")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Decide request" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("✓ Requested within the Refund window")).toBeTruthy();
    expect(within(dialog).getByText("✓ The photo supports the reason")).toBeTruthy();
    expect(within(dialog).getByText("“Seal is broken in the photo”")).toBeTruthy();
  });
});

describe("a refund over the Approval limit", () => {
  it("has no CEO step: a Manager goes straight to the refund steps, and an approved request is carried out", () => {
    render(<ReturnDetailView detail={detail({ status: "approved", goodsRequired: false, finalResolution: "refund" })} imageUrls={[]} />);
    expect(buttons()).toEqual(["Refunded…"]);
    expect(screen.queryByText(/CEO/)).toBeNull();
    cleanup();

    const approved = { id: "a1", action: "return.refund" as const, targetId: "15", amountInCentavos: 600000, limitInCentavos: 500000, reason: "Whole order spoiled",
      requesterId: "mario", requesterName: "Mario", status: "approved", requestedAt: new Date().toISOString(), managerName: "Mario", ceoName: "Owner", declineReason: null };
    render(<ReturnDetailView detail={detail({ status: "approved", goodsRequired: false, finalResolution: "refund" })} imageUrls={[]} requests={[approved]} />);
    expect(buttons()).toEqual(["Refunded…"]);
  });
});

describe("goods received and refunded", () => {
  it("asks before marking goods received", async () => {
    vi.mocked(markReturnGoodsReceived).mockResolvedValue({ ok: true, return: { id: 15, status: "goods received" } });
    view(detail({ status: "approved", goodsRequired: true }));

    fireEvent.click(screen.getByRole("button", { name: "Mark goods received" }));
    expect(markReturnGoodsReceived).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Mark received" }));

    await waitFor(() => expect(markReturnGoodsReceived).toHaveBeenCalledWith(15));
  });

  const refundable = () => detail({ status: "goods received", goodsRequired: true, finalResolution: "refund", items: [{ orderLineId: 1, product: "Smooth tub", size: "250g", quantity: 2, price: 10_950, condition: "sellable" }] });
  const dialog = () => within(screen.getByRole("alertdialog"));

  /** Fills the Refunded dialog: the amount sent, the reference number and the screenshot. */
  function fillRefunded(amount = "219") {
    fireEvent.change(dialog().getByLabelText(/Amount sent/), { target: { value: amount } });
    fireEvent.change(dialog().getByLabelText(/Reference number/), { target: { value: "GC-778899" } });
    fireEvent.change(dialog().getByLabelText("Transfer screenshot"), { target: { files: [new File(["x"], "proof.png", { type: "image/png" })] } });
  }

  it("asks for the amount sent, the reference number and the screenshot before marking Refunded, and waits for the server (2026-12-13)", async () => {
    vi.mocked(refundReturnByHand).mockResolvedValue({ ok: true } as never);
    view(refundable());

    fireEvent.click(screen.getByRole("button", { name: "Refunded…" }));
    expect(dialog().getByText("Approved: ₱219.00.")).toBeTruthy();
    const confirm = () => dialog().getByRole("button", { name: "Mark refunded" }) as HTMLButtonElement;
    expect(confirm().disabled).toBe(true);
    fillRefunded();
    expect(confirm().disabled).toBe(false);
    fireEvent.click(confirm());

    await waitFor(() => expect(refundReturnByHand).toHaveBeenCalledWith(15, { amount: "219", reference: "GC-778899", proof: "confirmed-image" }, undefined, {}));
  });

  it("shows the Manager the Customer's account in full to send the money to", () => {
    render(<ReturnDetailView detail={refundable()} imageUrls={[]} refundAccount={{ method: "gcash", accountName: "Maria Santos", accountNumber: "09171234567", bankName: null, source: "contact-number" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Refunded…" }));
    expect(dialog().getByText("GCash 09171234567")).toBeTruthy();
    expect(dialog().getByText("The Customer's account phone")).toBeTruthy();
  });

  it("offers a Manager the Delivery fee for a wrong or defective item, needing a reason, and sends it with the refund", async () => {
    vi.mocked(refundReturnByHand).mockResolvedValue({ ok: true } as never);
    view({ ...refundable(), reason: "wrong item", orderDeliveryFee: 15_000, deliveryFeeRefundable: true });

    fireEvent.click(screen.getByRole("button", { name: "Refunded…" }));
    fireEvent.click(dialog().getByRole("checkbox", { name: /Also refund the Delivery fee/ }));
    expect(dialog().getByText("Approved: ₱369.00.")).toBeTruthy();
    fireEvent.change(dialog().getByLabelText(/Why the Delivery fee comes back/), { target: { value: "Shop sent the wrong flavour" } });
    fillRefunded("369");
    fireEvent.click(dialog().getByRole("button", { name: "Mark refunded" }));

    await waitFor(() => expect(refundReturnByHand).toHaveBeenCalledWith(15, { amount: "369", reference: "GC-778899", proof: "confirmed-image" }, "Shop sent the wrong flavour", {}));
  });

  it("shows Items, Delivery fee and Total before approval, noting a Delivery fee a Manager may add", () => {
    view({ ...refundable(), status: "requested", reason: "defective", orderDeliveryFee: 15_000, deliveryFeeRefundable: true });
    expect(screen.getByText("Delivery fee").nextSibling?.textContent).toBe("₱0.00");
    expect(screen.getByText(/A Manager may add the ₱150\.00 Delivery fee/)).toBeTruthy();
    expect(screen.getByText("Refund amount").nextSibling?.textContent).toBe("₱219.00");
  });

  it("offers no Delivery fee when it cannot be refunded", () => {
    view(refundable());
    fireEvent.click(screen.getByRole("button", { name: "Refunded…" }));
    expect(screen.queryByRole("checkbox", { name: /Delivery fee/ })).toBeNull();
  });

  it("shows a refusal as an error and never as success", async () => {
    vi.mocked(refundReturnByHand).mockResolvedValue({ ok: false, reason: "This Return is not ready for its refund; refresh it before trying again." });
    view(refundable());

    fireEvent.click(screen.getByRole("button", { name: "Refunded…" }));
    fillRefunded();
    fireEvent.click(dialog().getByRole("button", { name: "Mark refunded" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This Return is not ready for its refund; refresh it before trying again."));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("treats an action that never answers as a failure", async () => {
    vi.mocked(refundReturnByHand).mockRejectedValue(new Error("offline"));
    view(refundable());

    fireEvent.click(screen.getByRole("button", { name: "Refunded…" }));
    fillRefunded();
    fireEvent.click(dialog().getByRole("button", { name: "Mark refunded" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("Refunded dialog", () => {
  it("says to send the money outside the system first, shows the approved amount, and names no Xendit", () => {
    render(<ReturnActions id={15} number="RMA-15" status="goods received" goodsRequired preferredResolution="refund" finalResolution="refund"
      refund={{ customerName: "Maria Santos", amount: 39_900, paymentMethod: "maya", items: [{ name: "Ube Halaya · Tub", quantity: 1 }] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Refunded…" }));
    const dialog = screen.getByRole("alertdialog", { name: "Mark RMA-15 Refunded?" });
    expect(within(dialog).getByText(/Send the money outside the system first/)).toBeTruthy();
    expect(within(dialog).getByText("Approved: ₱399.00.")).toBeTruthy();
    expect(dialog.textContent).not.toContain("Xendit");
  });
});

describe("Replacement Order", () => {
  it("links the Replacement Order", () => {
    render(<ReturnDetailView detail={detail({ replacementOrderId: 77 })} imageUrls={[]} role="manager" />);
    expect(screen.getByRole("link", { name: "Order #77" }).getAttribute("href")).toBe("/orders/77");
  });
});

describe("Return detail for a Deleted Customer", () => {
  it("tags the Customer without a profile link, and Return decisions are still offered", () => {
    render(<ReturnDetailView detail={detail({ customer: { id: "c1", name: "Deleted customer", deleted: true } })} imageUrls={[]} />);
    expect(screen.getByTestId("deleted-customer-tag").textContent).toBe("Deleted customer");
    expect(screen.queryByRole("link", { name: "Deleted customer" })).toBeNull();
    expect(screen.getByRole("button", { name: "Decide request" })).toBeTruthy();
  });
});

describe("Refund destination", () => {
  const masked = { method: "gcash" as const, accountName: "Maria Santos", maskedNumber: "•••••••4567", bankName: null };
  const view = (role: "staff" | "manager" | null, overrides: Partial<ReturnDetail> = {}, request?: import("@/features/approvals/view").ApprovalView) =>
    render(<ReturnDetailView detail={detail({ status: "approved", goodsRequired: false, finalResolution: "refund", refundDestination: masked, refundDestinationLocked: true, ...overrides })}
      imageUrls={[]} role={role} destinationRequest={request} />);
  const card = () => within(screen.getByRole("heading", { name: "Refund destination" }).closest("section")!);

  it("shows the number masked and says it is locked", () => {
    view("staff");
    expect(card().getByTestId("destination-number").textContent).toBe("•••••••4567");
    expect(card().getByText(/Locked when the Return was approved/)).toBeTruthy();
  });

  it("never offers the full number: Xendit sends the money, so nobody types it", () => {
    for (const role of ["staff", "manager"] as const) {
      view(role, { status: "goods received", goodsRequired: true });
      expect(card().queryByRole("button", { name: /full number/ })).toBeNull();
      cleanup();
    }
  });

  it("lets a Manager change it only with every field, a reason and the Customer's confirmation, waiting for the server", async () => {
    vi.mocked(changeRefundDestination).mockResolvedValue({ ok: true, destination: { ...masked, method: "maya" } });
    view("manager");
    fireEvent.click(card().getByRole("button", { name: "Change destination…" }));
    const dialog = within(screen.getByRole("alertdialog"));
    const confirm = () => dialog.getByRole("button", { name: "Change destination" }) as HTMLButtonElement;
    expect(confirm().disabled).toBe(true);
    selectOption(/Refund method/, "Maya", dialog);
    fireEvent.change(dialog.getByLabelText(/Account name/), { target: { value: "Maria S. Santos" } });
    fireEvent.change(dialog.getByLabelText(/Account number/), { target: { value: "09189876543" } });
    fireEvent.change(dialog.getByLabelText(/Reason/), { target: { value: "Her GCash was closed" } });
    expect(confirm().disabled).toBe(true);
    fireEvent.click(dialog.getByLabelText(/Customer confirmed/));
    fireEvent.click(confirm());
    expect(dialog.getByRole("button", { name: "Changing…" })).toBeTruthy();
    await waitFor(() => expect(changeRefundDestination).toHaveBeenCalledWith(15, { method: "maya", accountName: "Maria S. Santos", accountNumber: "09189876543", bankName: null, reason: "Her GCash was closed", customerConfirmed: true }, { reason: "Her GCash was closed" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("The refund destination was changed."));
  });

  it("tells a Manager why when the server refuses, and the number stays masked", async () => {
    vi.mocked(changeRefundDestination).mockResolvedValue({ ok: false, reason: "Money was already sent." });
    view("manager");
    fireEvent.click(card().getByRole("button", { name: "Change destination…" }));
    const dialog = within(screen.getByRole("alertdialog"));
    fireEvent.change(dialog.getByLabelText(/Account name/), { target: { value: "Maria" } });
    fireEvent.change(dialog.getByLabelText(/Account number/), { target: { value: "09189876543" } });
    fireEvent.change(dialog.getByLabelText(/Reason/), { target: { value: "Closed" } });
    fireEvent.click(dialog.getByLabelText(/Customer confirmed/));
    fireEvent.click(dialog.getByRole("button", { name: "Change destination" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Money was already sent."));
    expect(card().getByTestId("destination-number").textContent).toBe("•••••••4567");
  });

  it("asks for a bank name only for a bank transfer", () => {
    view("manager");
    fireEvent.click(card().getByRole("button", { name: "Change destination…" }));
    const dialog = within(screen.getByRole("alertdialog"));
    expect(dialog.queryByLabelText(/Bank name/)).toBeNull();
    selectOption(/Refund method/, "Bank transfer", dialog);
    expect(dialog.getByLabelText(/Bank name/)).toBeTruthy();
  });

  it("shows Staff Request approval, then Waiting", () => {
    view("staff");
    expect(card().queryByRole("button", { name: "Change destination…" })).toBeNull();
    expect(card().getByRole("button", { name: "Request approval to change…" })).toBeTruthy();
    cleanup();
    view("staff", {}, { id: "d1", action: "return.change-destination", targetId: "15", status: "waiting-manager" } as never);
    expect(card().getByText("Waiting for approval")).toBeTruthy();
  });

  it("offers nothing to change to an unknown Role, nor after the money was sent", () => {
    view(null); expect(card().queryByRole("button", { name: /Change|Request approval|full number/ })).toBeNull(); cleanup();
    view("manager", { status: "refunded" });
    expect(card().queryByRole("button", { name: /Change destination/ })).toBeNull();
  });

  it("says when the Customer gave none, and hides the card on a replacement", () => {
    view("manager", { refundDestination: null });
    expect(card().getByText(/has not confirmed a refund destination/)).toBeTruthy();
    cleanup();
    view("manager", { preferredResolution: "replacement", finalResolution: "replacement" });
    expect(screen.queryByRole("heading", { name: "Refund destination" })).toBeNull();
  });
});

describe("Refund email not sent", () => {
  const failed = { emailFailures: [{ kind: "return-refunded" as const, occurrence: "15", reason: "mailbox full" }] };
  const open = (role: "staff" | null) => render(<ReturnDetailView detail={detail({ status: "refunded", ...failed })} imageUrls={[]} role={role} />);

  it("shows the notice and, after confirming, resends once, then says so", async () => {
    vi.mocked(resendStatusEmail).mockResolvedValue({ ok: true });
    open("staff");
    expect(screen.getByText("Email not sent")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Resend refund email" }));
    expect(resendStatusEmail).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Resend email" }));
    await waitFor(() => expect(resendStatusEmail).toHaveBeenCalledWith(1042, "return-refunded", "15"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Refund email sent."));
  });

  it("says why when the storefront refuses, and keeps the notice", async () => {
    vi.mocked(resendStatusEmail).mockResolvedValue({ ok: false, reason: "Resend is not available right now." });
    open("staff");
    fireEvent.click(screen.getByRole("button", { name: "Resend refund email" }));
    fireEvent.click(screen.getByRole("button", { name: "Resend email" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Resend is not available right now."));
    expect(screen.getByText("Email not sent")).toBeTruthy();
  });

  it("is read-only for an unknown Role", () => {
    open(null);
    expect(screen.getByText("Email not sent")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Resend refund email" })).toBeNull();
  });
});

describe("the Return loading skeleton", () => {
  it("shows the page's two columns, with the same cards, at once", async () => {
    const { default: Loading } = await import("@/app/(app)/refund-requests/[id]/loading");
    render(<Loading />);
    expect(screen.getByRole("status", { name: "Loading Return" })).toBeTruthy();
    const columns = screen.getAllByTestId("loading-column").map((c) => within(c).queryAllByRole("heading", { level: 2 }).map((h) => h.textContent));
    expect(columns).toEqual([["Items", "Reason", "Evidence"], ["Lot codes", "Order", "Refund destination", "History"]]);
    for (const column of screen.getAllByTestId("loading-column")) expect(column.className).toContain("[scrollbar-gutter:stable]");
  });
});
