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
  markReturnRefunded: vi.fn(),
  markReturnReplaced: vi.fn(),
  extendRefundWindow: vi.fn(),
  changeRefundDestination: vi.fn(),
  revealRefundDestination: vi.fn(),
}));
vi.mock("@/features/returns/refund-proof-actions", () => ({ saveRefundProof: vi.fn(), correctRefundReading: vi.fn(), proceedDespiteRefundFlag: vi.fn() }));
vi.mock("@/features/orders/actions", () => ({ resendStatusEmail: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { resendStatusEmail } from "@/features/orders/actions";
import { saveRefundProof } from "@/features/returns/refund-proof-actions";
import { approveReturn, changeRefundDestination, declineReturn, decideReturn, extendRefundWindow, revealRefundDestination, markReturnGoodsReceived, markReturnRefunded, markReturnReplaced } from "@/features/returns/actions";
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

const picture = (name = "proof.png", type = "image/png") => new File([new Uint8Array([1, 2, 3])], name, { type });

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
    ["requested", null, ["Decide return", "Courier damage…"]],
    ["approved", true, ["Mark goods received"]],
    ["approved", false, ["Refund through Xendit", "Save refund proof"]],
    ["goods received", true, ["Refund through Xendit", "Save refund proof", "Save inspection"]],
    ["refunded", true, []],
    ["replaced", true, []],
    ["declined", null, []],
    ["cancelled", null, []],
  ] as const)("offers only the allowed actions for %s (goods required: %s)", (status, goodsRequired, expected) => {
    view(detail({ status, goodsRequired, finalResolution: status === "requested" ? null : "refund" }));

    expect(buttons()).toEqual(expected);
  });

  it("offers Mark replaced, not Mark refunded, once Staff chose a replacement", () => {
    view(detail({ status: "approved", goodsRequired: false, finalResolution: "replacement" }));
    expect(buttons()).toEqual(["Send replacement"]);
    cleanup();

    view(detail({ status: "goods received", goodsRequired: true, finalResolution: "replacement" }));
    expect(buttons()).toEqual(["Send replacement", "Save inspection"]);
  });

  it("shows the preferred and final Resolution", () => {
    view(detail({ status: "approved", goodsRequired: false, preferredResolution: "refund", finalResolution: "replacement" }));

    expect(screen.getByText("Customer preferred").nextElementSibling?.textContent).toBe("Refund");
    expect(screen.getByText("Staff decided").nextElementSibling?.textContent).toBe("Replacement");
  });

  it("shows only the preference before Staff decide", () => {
    view(detail({ preferredResolution: "replacement" }));

    expect(screen.getByText("Customer preferred").nextElementSibling?.textContent).toBe("Replacement");
    expect(screen.queryByText(/Staff decided/)).toBeNull();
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
    expect(screen.queryByText("Refund proof")).toBeNull();
  });

  it("shows a decline reason on a declined Return", () => {
    view(detail({ status: "declined", declineReason: "Photos show normal wear" }));

    expect(screen.getByText("Declined: Photos show normal wear")).toBeTruthy();
  });
});

describe("the Return detail layout", () => {
  const column = (name: string) => screen.getByRole("region", { name });
  const headings = (name: string) => within(column(name)).queryAllByRole("heading", { level: 2 }).map((h) => h.textContent);

  it("splits the cards into two columns that each scroll on their own", () => {
    view(detail());

    expect(headings("Return and goods")).toEqual(["Reason", "Items", "Evidence"]);
    expect(headings("Order and history")).toEqual(["Order", "Refund destination", "Refund window", "History"]);
    for (const name of ["Return and goods", "Order and history"]) {
      expect(column(name).className).toContain("overflow-y-auto");
      expect(column(name).tabIndex).toBe(0);
    }
  });

  it("keeps the inspection and refund proof with the goods", () => {
    view(detail({ status: "goods received", goodsRequired: true, finalResolution: "refund", refundProofFileId: "proof-1" }), undefined, undefined, { refundProofUrl: "https://files/proof-1" });

    expect(headings("Return and goods")).toEqual(["Reason", "Inspect what came back", "Items", "Evidence", "Refund proof"]);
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
  const open = (overrides: Partial<ReturnDetail> = {}, stock?: import("@/features/returns/replacement-stock").ReplacementStock) => {
    render(<ReturnDetailView detail={detail(overrides)} imageUrls={[]} stock={stock} />);
    fireEvent.click(screen.getByRole("button", { name: "Decide return" }));

    return screen.getByRole("alertdialog");
  };
  const confirm = (dialog: HTMLElement, name: RegExp) => within(dialog).getByRole("button", { name }) as HTMLButtonElement;

  it("cannot be confirmed until the Manager says whether the goods must come back", () => {
    const dialog = open();

    expect(confirm(dialog, /Approve refund/).disabled).toBe(true);
    expect(decideReturn).not.toHaveBeenCalled();
  });

  it.each([
    ["Yes, inspect them before finishing", true],
    ["No, refund without the goods", false],
  ])("sends a refund with the choice %s", async (label, goodsRequired) => {
    vi.mocked(decideReturn).mockResolvedValue({ ok: true, return: { id: 15, status: "approved" } });
    const dialog = open();

    fireEvent.click(within(dialog).getByLabelText(label));
    fireEvent.click(confirm(dialog, /Approve refund/));

    await waitFor(() => expect(decideReturn).toHaveBeenCalledWith(15, { outcome: "refund", goodsRequired }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("RMA-15 approved."));
  });

  it.each(["refund", "replacement"] as const)("starts on the Customer's preference (%s)", (preferred) => {
    const dialog = open({ preferredResolution: preferred });

    expect((within(dialog).getByLabelText(new RegExp(`^${preferred}`, "i")) as HTMLInputElement).checked).toBe(true);
  });

  it("sends a replacement now when the goods need not come back", async () => {
    vi.mocked(decideReturn).mockResolvedValue({ ok: true, return: { id: 15, status: "replaced" } });
    const dialog = open({}, { state: "available" });

    fireEvent.click(within(dialog).getByLabelText(/^replacement/i));
    fireEvent.click(within(dialog).getByLabelText("No, send the replacement now"));
    fireEvent.click(confirm(dialog, /Approve replacement/));

    await waitFor(() => expect(decideReturn).toHaveBeenCalledWith(15, { outcome: "replacement", goodsRequired: false }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("RMA-15: Replacement Order created."));
  });

  it("does not offer a replacement when an item is out of stock, and says which", () => {
    const dialog = open({ preferredResolution: "replacement" }, { state: "short", items: [{ product: "Halaya tub", size: "L" }] });
    const replacement = within(dialog).getByLabelText(/^replacement/i) as HTMLInputElement;

    expect(replacement.disabled).toBe(true);
    expect(replacement.checked).toBe(false);
    expect(within(dialog).getByText("Out of stock: Halaya tub (L).")).toBeTruthy();
  });

  it("rejects only with a reason, which is shown to the Customer", async () => {
    vi.mocked(decideReturn).mockResolvedValue({ ok: true, return: { id: 15, status: "declined" } });
    const dialog = open();

    fireEvent.click(within(dialog).getByLabelText(/^reject/i));
    const reject = confirm(dialog, /Reject Return/);
    expect(reject.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Reason, shown to the Customer/), { target: { value: "   " } });
    expect(reject.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Reason, shown to the Customer/), { target: { value: "Normal wear" } });
    fireEvent.click(reject);

    await waitFor(() => expect(decideReturn).toHaveBeenCalledWith(15, { outcome: "reject", reason: "Normal wear" }));
    expect(approveReturn).not.toHaveBeenCalled();
    expect(declineReturn).not.toHaveBeenCalled();
  });

  it("shows what Staff checked when they asked", () => {
    render(<ReturnDetailView detail={detail()} imageUrls={[]} requests={[{ id: "r1", action: "return.decide", targetId: "15", amountInCentavos: 0, limitInCentavos: 0,
      reason: "Seal is broken in the photo", requesterId: "ana", requesterName: "Ana Reyes", status: "waiting-manager", requestedAt: new Date().toISOString(),
      managerName: null, ceoName: null, declineReason: null, check: { inWindow: true, photoSupportsReason: true } }]} />);
    expect(screen.getByText("Ana Reyes asked you to decide")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Decide return" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("✓ Requested within the Refund window")).toBeTruthy();
    expect(within(dialog).getByText("✓ The photo supports the reason")).toBeTruthy();
    expect(within(dialog).getByText("“Seal is broken in the photo”")).toBeTruthy();
  });
});

describe("a refund over the Approval limit", () => {
  it("has no CEO step: a Manager goes straight to the refund steps, and an approved request is carried out", () => {
    render(<ReturnDetailView detail={detail({ status: "approved", goodsRequired: false, finalResolution: "refund" })} imageUrls={[]} />);
    expect(buttons()).toEqual(["Refund through Xendit", "Save refund proof"]);
    expect(screen.queryByText(/CEO/)).toBeNull();
    cleanup();

    const approved = { id: "a1", action: "return.refund" as const, targetId: "15", amountInCentavos: 600000, limitInCentavos: 500000, reason: "Whole order spoiled",
      requesterId: "mario", requesterName: "Mario", status: "approved", requestedAt: new Date().toISOString(), managerName: "Mario", ceoName: "Owner", declineReason: null };
    render(<ReturnDetailView detail={detail({ status: "approved", goodsRequired: false, finalResolution: "refund" })} imageUrls={[]} requests={[approved]} />);
    expect(buttons()).toEqual(["Refund through Xendit", "Save refund proof"]);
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

  const refundable = () => detail({ status: "goods received", goodsRequired: true, finalResolution: "refund" });
  /** Fills what Staff record with a refund (#613), then attaches the proof. The amount is left as the dialog pre-fills it. */
  const fillDetails = (dialog: ReturnType<typeof within>, reference = "GC-2026-0001") => {
    selectOption(/Sent by/, "GCash", dialog);
    fireEvent.change(dialog.getByLabelText(/Reference/), { target: { value: reference } });
  };
  const attach = (file: File) => {
    const dialog = within(screen.getByRole("alertdialog"));
    fillDetails(dialog);
    fireEvent.change(dialog.getByLabelText("Refund proof"), { target: { files: [file] } });
  };
  const confirmRefund = () =>
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save proof" }));

  it("cannot mark refunded until a refund proof is attached", () => {
    view(refundable());

    fireEvent.click(screen.getByRole("button", { name: "Save refund proof" }));
    const confirm = within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save proof" }) as HTMLButtonElement;

    expect(confirm.disabled).toBe(true);
    expect(saveRefundProof).not.toHaveBeenCalled();
  });

  it("refuses a proof that is not a JPG or PNG", () => {
    view(refundable());

    fireEvent.click(screen.getByRole("button", { name: "Save refund proof" }));
    attach(picture("proof.gif", "image/gif"));

    expect(within(screen.getByRole("alertdialog")).getByRole("alert")).toBeTruthy();
    expect((within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save proof" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("asks before marking refunded, and sends the proof", async () => {
    vi.mocked(saveRefundProof).mockResolvedValue({ ok: true });
    view(refundable());

    fireEvent.click(screen.getByRole("button", { name: "Save refund proof" }));
    attach(picture());
    expect(saveRefundProof).not.toHaveBeenCalled();
    confirmRefund();

    await waitFor(() => expect(saveRefundProof).toHaveBeenCalledTimes(1));
    const [id, form] = vi.mocked(saveRefundProof).mock.calls[0];
    expect(id).toBe(15);
    expect((form as FormData).get("proof")).toBe("confirmed-image");
  });

  it("offers a Manager the Delivery fee for a wrong or defective item, needing a reason, and sends it with the proof", async () => {
    vi.mocked(saveRefundProof).mockResolvedValue({ ok: true });
    view({ ...refundable(), reason: "wrong item", orderDeliveryFee: 15_000, deliveryFeeRefundable: true });

    fireEvent.click(screen.getByRole("button", { name: "Save refund proof" }));
    attach(picture());
    const dialog = within(screen.getByRole("alertdialog"));
    expect(dialog.getByText(/The Delivery fee is not included/)).toBeTruthy();
    fireEvent.click(dialog.getByRole("checkbox", { name: /Also refund the Delivery fee/ }));
    expect(dialog.getByText("Items").nextSibling?.textContent).toBe("₱219.00");
    expect(dialog.getByText("Delivery fee").nextSibling?.textContent).toBe("₱150.00");
    expect(dialog.getByText("Total").nextSibling?.textContent).toBe("₱369.00");
    expect((dialog.getByRole("button", { name: "Save proof" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText(/Reason/), { target: { value: "Shop sent the wrong flavour" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save proof" }));

    await waitFor(() => expect(saveRefundProof).toHaveBeenCalledTimes(1));
    const form = vi.mocked(saveRefundProof).mock.calls[0][1] as FormData;
    expect(form.get("includeDeliveryFee")).toBe("true");
    expect(form.get("deliveryFeeReason")).toBe("Shop sent the wrong flavour");
  });

  it("shows Items, Delivery fee and Total before approval, noting a Delivery fee a Manager may add", () => {
    view({ ...refundable(), status: "requested", reason: "defective", orderDeliveryFee: 15_000, deliveryFeeRefundable: true });
    expect(screen.getByText("Delivery fee").nextSibling?.textContent).toBe("₱0.00");
    expect(screen.getByText(/A Manager may add the ₱150\.00 Delivery fee/)).toBeTruthy();
    expect(screen.getByText("Refund amount").nextSibling?.textContent).toBe("₱219.00");
  });

  it("offers no Delivery fee when it cannot be refunded", () => {
    view(refundable());
    fireEvent.click(screen.getByRole("button", { name: "Save refund proof" }));
    expect(screen.queryByRole("checkbox", { name: /Delivery fee/ })).toBeNull();
  });

  it("asks before marking replaced", async () => {
    vi.mocked(markReturnReplaced).mockResolvedValue({ ok: true, return: { id: 15, status: "replaced" } });
    view(detail({ status: "approved", goodsRequired: false, finalResolution: "replacement" }));

    fireEvent.click(screen.getByRole("button", { name: "Send replacement" }));
    expect(markReturnReplaced).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Create Replacement Order" }));

    await waitFor(() => expect(markReturnReplaced).toHaveBeenCalledWith(15));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("RMA-15: Replacement Order created."));
  });

  it("shows a refusal as an error and never as success", async () => {
    vi.mocked(saveRefundProof).mockResolvedValue({ ok: false, reason: "Return already changed; refresh it before trying again." });
    view(refundable());

    fireEvent.click(screen.getByRole("button", { name: "Save refund proof" }));
    attach(picture());
    confirmRefund();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Return already changed; refresh it before trying again."));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("treats an action that never answers as a failure", async () => {
    vi.mocked(saveRefundProof).mockRejectedValue(new Error("offline"));
    view(refundable());

    fireEvent.click(screen.getByRole("button", { name: "Save refund proof" }));
    attach(picture());
    confirmRefund();

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("Issue refund dialog", () => {
  it("shows the Figma dialog: items, where the money goes back, the amount and the proof", () => {
    render(<ReturnActions id={15} number="RMA-15" status="goods received" goodsRequired preferredResolution="refund" finalResolution="refund"
      refund={{ customerName: "Maria Santos", amount: 39_900, paymentMethod: "maya", items: [{ name: "Ube Halaya · Tub", quantity: 1 }] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Save refund proof" }));
    const dialog = screen.getByRole("alertdialog", { name: "Save refund proof" });
    expect(within(dialog).getByText(/RMA-15 · Maria Santos · paid ₱399\.00 via Maya/)).toBeTruthy();
    expect(within(dialog).getByText("Send back by Maya")).toBeTruthy();
    expect(within(dialog).getByText("Refund amount")).toBeTruthy();
    expect((within(dialog).getByRole("button", { name: "Save proof" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Refund window", () => {
  const view = (role: "staff" | "manager" | null, overrides: Partial<ReturnDetail> = {}, windowRequest?: import("@/features/approvals/view").ApprovalView) =>
    render(<ReturnDetailView detail={detail({ orderStatus: "delivered", refundWindowEndsAt: new Date("2026-11-16T10:00:00Z"), ...overrides })} imageUrls={[]} role={role} windowRequest={windowRequest} />);

  it("lets a Manager extend with a reason, waiting for the server", async () => {
    vi.mocked(extendRefundWindow).mockResolvedValue({ ok: true, endsAt: new Date() });
    view("manager");
    fireEvent.click(screen.getByRole("button", { name: "Extend by 24 hours…" }));
    const dialog = screen.getByRole("alertdialog");
    expect((within(dialog).getByRole("button", { name: "Extend" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Travelling" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Extend" }));
    await waitFor(() => expect(extendRefundWindow).toHaveBeenCalledWith(1042, "Travelling", {}));
  });

  it("shows Staff Request approval, and Waiting once asked", async () => {
    vi.mocked(extendRefundWindow).mockResolvedValue({ ok: false, reason: "Waiting for approval" } as never);
    view("staff");
    expect(screen.queryByRole("button", { name: "Extend by 24 hours…" })).toBeNull();
    fireEvent.click(within(screen.getByRole("heading", { name: "Refund window" }).closest("section")!).getByRole("button", { name: "Request approval…" }));
    fireEvent.change(within(screen.getByRole("alertdialog")).getByLabelText(/Reason/), { target: { value: "Travelling" } });
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.error).not.toHaveBeenCalled();
    cleanup();
    view("staff", {}, { id: "w1", action: "return.extend-window", targetId: "1042", status: "waiting-manager" } as never);
    expect(screen.getByText("Waiting for approval")).toBeTruthy();
  });

  it("offers nothing to an unknown Role, or once it was extended", () => {
    view(null); expect(screen.queryByRole("button", { name: /Extend by|Request approval/ })).toBeNull(); cleanup();
    view("manager", { refundWindowExtendedAt: new Date() });
    expect(screen.queryByRole("button", { name: /Extend by/ })).toBeNull();
    expect(screen.getByText(/cannot be extended again/)).toBeTruthy();
  });

  it("links the Replacement Order", () => {
    view("manager", { replacementOrderId: 77 });
    expect(screen.getByRole("link", { name: "Order #77" }).getAttribute("href")).toBe("/orders/77");
  });
});

describe("Return detail for a Deleted Customer", () => {
  it("tags the Customer without a profile link, and Return decisions are still offered", () => {
    render(<ReturnDetailView detail={detail({ customer: { id: "c1", name: "Deleted customer", deleted: true } })} imageUrls={[]} />);
    expect(screen.getByTestId("deleted-customer-tag").textContent).toBe("Deleted customer");
    expect(screen.queryByRole("link", { name: "Deleted customer" })).toBeNull();
    expect(screen.getByRole("button", { name: "Decide return" })).toBeTruthy();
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

  it("opens the full number at once with a pending label, hides it again, and never shows it when not ready", async () => {
    vi.mocked(revealRefundDestination).mockResolvedValue({ ok: true, destination: { method: "gcash", accountName: "Maria Santos", accountNumber: "09171234567", bankName: null } });
    view("staff");
    fireEvent.click(card().getByRole("button", { name: "Show full number to send the refund" }));
    expect(card().getByRole("button", { name: "Opening…" })).toBeTruthy();
    await waitFor(() => expect(card().getByTestId("destination-number").textContent).toBe("09171234567"));
    await waitFor(() => expect(card().getByRole("button", { name: "Hide full number" })).toBeTruthy());
    fireEvent.click(card().getByRole("button", { name: "Hide full number" }));
    expect(card().getByTestId("destination-number").textContent).toBe("•••••••4567");
    cleanup();
    view("staff", { status: "approved", goodsRequired: true });
    expect(card().queryByRole("button", { name: /full number/ })).toBeNull();
  });

  it("says why when the full number is refused", async () => {
    vi.mocked(revealRefundDestination).mockResolvedValue({ ok: false, reason: "The full number is shown only when the refund is ready to be sent." });
    view("manager");
    fireEvent.click(card().getByRole("button", { name: "Show full number to send the refund" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The full number is shown only when the refund is ready to be sent."));
    expect(card().getByTestId("destination-number").textContent).toBe("•••••••4567");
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
