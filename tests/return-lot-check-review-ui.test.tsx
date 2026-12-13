// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { refresh, toast } = vi.hoisted(() => ({ refresh: vi.fn(), toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/features/returns/actions", () => ({
  approveReturn: vi.fn(), declineReturn: vi.fn(), decideReturn: vi.fn(), requestReturnDecision: vi.fn(), markReturnGoodsReceived: vi.fn(),
  requestLotCheckReview: vi.fn(), reopenReturn: vi.fn(), keepReturnRejected: vi.fn(),
}));
vi.mock("@/features/returns/refund-return-actions", () => ({ refundReturn: vi.fn(), refundReturnByHand: vi.fn() }));

import type { ApprovalView } from "@/features/approvals/view";
import { ReturnActions } from "@/features/returns/return-actions";
import { keepReturnRejected, reopenReturn, requestLotCheckReview } from "@/features/returns/actions";
import type { ShopRole } from "@/lib/portal/roles";

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const waiting: ApprovalView = {
  id: "r1", action: "return.reopen", targetId: "301", amountInCentavos: 219_000, limitInCentavos: 500_000, reason: "The photo shows lot 24A-118.",
  requesterId: "ana", requesterName: "Ana", status: "waiting-manager", requestedAt: "2026-12-08T11:00:00Z",
  managerName: null, ceoName: null, declineReason: null,
};
const actions = (role: ShopRole, { lotCheck = true, requests = [] as ApprovalView[] } = {}) => render(
  <ReturnActions id={301} number="RMA-301" status="declined" goodsRequired={null} preferredResolution="refund" finalResolution={null}
    role={role} requests={requests} lotCheckRejected={lotCheck} />);
const send = (button: string, label: RegExp, text: string, confirm: string) => {
  fireEvent.click(screen.getByRole("button", { name: button }));
  const dialog = screen.getByRole("alertdialog");
  expect((within(dialog).getByRole("button", { name: confirm }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value: text } });
  fireEvent.click(within(dialog).getByRole("button", { name: confirm }));
};

describe("Staff on a Lot-check rejection", () => {
  it("send it to a Manager with a required note", async () => {
    vi.mocked(requestLotCheckReview).mockResolvedValue({ ok: true, approvalId: "r1" });
    actions("staff");
    send("Request Manager review…", /Note for the Manager/, "The photo shows lot 24A-118.", "Send request");
    await waitFor(() => expect(requestLotCheckReview).toHaveBeenCalledWith(301, "The photo shows lot 24A-118."));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it("see the refusal in plain words", async () => {
    vi.mocked(requestLotCheckReview).mockResolvedValue({ ok: false, reason: "A Manager was already asked to review this Return." });
    actions("staff");
    send("Request Manager review…", /Note for the Manager/, "Again", "Send request");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("A Manager was already asked to review this Return."));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("see Waiting for approval once asked, and nothing on a person's rejection", () => {
    actions("staff", { requests: [waiting] });
    expect(screen.queryByRole("button", { name: "Request Manager review…" })).toBeNull();
    cleanup();
    actions("staff", { lotCheck: false });
    expect(screen.queryByRole("button", { name: "Request Manager review…" })).toBeNull();
  });
});

describe("Managers on a Lot-check rejection", () => {
  it("reopen it for review with their own note, seeing Staff's request", async () => {
    vi.mocked(reopenReturn).mockResolvedValue({ ok: true });
    actions("manager", { requests: [waiting] });
    expect(screen.getByText("Ana asked for a review")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reopen for review" }));
    expect(within(screen.getByRole("alertdialog")).getByText("“The photo shows lot 24A-118.”")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    send("Reopen for review", /^Note/, "IMS had it.", "Reopen");
    await waitFor(() => expect(reopenReturn).toHaveBeenCalledWith(301, "IMS had it."));
  });

  it("keep it rejected with a reason, and see a refusal", async () => {
    vi.mocked(keepReturnRejected).mockResolvedValue({ ok: false, reason: "No review request is waiting for this Return; refresh it." });
    actions("manager", { requests: [waiting] });
    send("Keep rejected", /Reason for Ana/, "Not our label.", "Keep rejected");
    await waitFor(() => expect(keepReturnRejected).toHaveBeenCalledWith(301, "Not our label."));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No review request is waiting for this Return; refresh it."));
  });

  it("can reopen without a request; Keep rejected only shows while one waits; a person's rejection has neither", () => {
    actions("manager");
    expect(screen.getByRole("button", { name: "Reopen for review" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Keep rejected" })).toBeNull();
    cleanup();
    actions("manager", { lotCheck: false });
    expect(screen.queryByRole("button", { name: "Reopen for review" })).toBeNull();
  });
});
