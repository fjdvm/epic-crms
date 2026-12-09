// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { refresh, toast } = vi.hoisted(() => ({ refresh: vi.fn(), toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/features/files/client", () => ({ uploadFile: vi.fn() }));
vi.mock("@/features/approvals/actions", () => ({ decideApproval: vi.fn() }));
vi.mock("@/features/returns/actions", () => ({
  approveReturn: vi.fn(), declineReturn: vi.fn(), decideReturn: vi.fn(), requestReturnDecision: vi.fn(), markReturnGoodsReceived: vi.fn(),
}));
vi.mock("@/features/returns/xendit-refund-actions", () => ({ refundReturnThroughXendit: vi.fn() }));

import { ApprovalsList } from "@/features/approvals/approvals-list";
import { decideApproval } from "@/features/approvals/actions";
import { escalationToView, kindOf, type ApprovalView } from "@/features/approvals/view";
import { ReturnActions } from "@/features/returns/return-actions";
import { RoleStrip } from "@/features/dashboard/role-strip";
import { shopRole } from "@/lib/portal/roles";
import { approveReturn, requestReturnDecision } from "@/features/returns/actions";
import { chooseFilter, chooseSort, dropdownChoice, openDropdown } from "./filter-menu-helper";

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const NOW = Date.parse("2026-11-15T10:00:00Z");
const request = (o: Partial<ApprovalView> = {}): ApprovalView => ({
  id: "r1", action: "return.refund", targetId: "15", amountInCentavos: 39_900, limitInCentavos: 500_000, reason: "Replacement is too late",
  requesterId: "ana", requesterName: "Ana", status: "waiting-manager", requestedAt: "2026-11-15T09:35:00Z",
  managerName: null, ceoName: null, declineReason: null, ...o,
});

describe("Staff Request approval", () => {
  const actions = (requests: ApprovalView[] = []) => render(
    <ReturnActions id={15} number="RMA-15" status="requested" goodsRequired={null} preferredResolution="refund" finalResolution={null} role="staff" requests={requests} />);

  it("shows Request approval · decide return instead of the outcome buttons, with the window and photo check", async () => {
    vi.mocked(requestReturnDecision).mockResolvedValue({ ok: true, approvalId: "r1" });
    render(<ReturnActions id={15} number="RMA-15" status="requested" goodsRequired={null} preferredResolution="refund" finalResolution={null} role="staff" inWindow reasonLabel="Damaged" />);
    expect(screen.queryByRole("button", { name: "Decide return" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Request approval · decide return" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Requested within the Refund window")).toBeTruthy();
    fireEvent.click(within(dialog).getByLabelText("Yes, the photo shows it"));
    fireEvent.click(within(dialog).getByLabelText(/Lot code visible and matches/));
    fireEvent.click(within(dialog).getByLabelText(/Product fault/));
    fireEvent.change(within(dialog).getByLabelText(/Note for the Manager/), { target: { value: "Photos match" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(requestReturnDecision).toHaveBeenCalledWith(15, { photoSupportsReason: true, note: "Photos match", batchCodeMatches: true, expiryMatches: false, cause: "product-fault" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(approveReturn).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says when the request came after the window", () => {
    render(<ReturnActions id={15} number="RMA-15" status="requested" goodsRequired={null} preferredResolution="refund" finalResolution={null} role="staff" inWindow={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Request approval · decide return" }));
    expect(within(screen.getByRole("alertdialog")).getByText("Requested after the Refund window closed")).toBeTruthy();
  });

  it("cannot send without the photo check and a note", () => {
    actions();
    fireEvent.click(screen.getByRole("button", { name: "Request approval · decide return" }));
    const dialog = screen.getByRole("alertdialog");
    const send = within(dialog).getByRole("button", { name: "Send request" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Note for the Manager/), { target: { value: "Photos match" } });
    expect(send.disabled).toBe(true);
    fireEvent.click(within(dialog).getByLabelText("No, or it is unclear"));
    expect(send.disabled).toBe(true);
    fireEvent.click(within(dialog).getByLabelText(/Courier damage/));
    expect(send.disabled).toBe(false);
  });

  it("says why when the request is refused", async () => {
    vi.mocked(requestReturnDecision).mockResolvedValue({ ok: false, reason: "A Manager was already asked to decide this Return." });
    actions();
    fireEvent.click(screen.getByRole("button", { name: "Request approval · decide return" }));
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByLabelText("Yes, the photo shows it"));
    fireEvent.click(within(dialog).getByLabelText(/Product fault/));
    fireEvent.change(within(dialog).getByLabelText(/Note for the Manager/), { target: { value: "Photos match" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("shows Waiting for approval, not the button, once requested", () => {
    actions([request()]);
    expect(screen.getByText("Waiting for approval")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Request approval · decide return" })).toBeNull();
  });

  it("lets Staff finish an approved refund through Xendit with that approval, with no proof to save", async () => {
    render(<ReturnActions id={15} number="RMA-15" status="approved" goodsRequired={false} preferredResolution="refund" finalResolution="refund" role="staff" requests={[request({ status: "approved" })]} />);
    expect(screen.getByRole("button", { name: "Refund through Xendit" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save refund proof" })).toBeNull();
  });

  it("shows no actions to an unknown Role", () => {
    render(<ReturnActions id={15} number="RMA-15" status="requested" goodsRequired={null} preferredResolution="refund" finalResolution={null} role={null} />);
    expect(screen.getByText("View only")).toBeTruthy();
  });
});

describe("Manager approvals list", () => {
  const list = (requests: ApprovalView[], role: "manager" | null = "manager") => render(<ApprovalsList requests={requests} role={role} now={NOW} />);


  it("puts the Type, Requested by and Sort menus above the status tabs, as on Customers", () => {
    list([request({})]);
    const toolbar = screen.getByRole("search", { name: "Search, filter and sort requests" });
    expect(toolbar.compareDocumentPosition(screen.getByRole("tablist", { name: "Request status" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(toolbar).getByRole("button", { name: /^Sort:/ })).toBeTruthy();
  });
  it("narrows the requests with the search box: target, requester or reason", () => {
    list([request(), request({ id: "r2", action: "escalation", targetId: "259", requesterName: "Fitz Martin", reason: "Food safety" })]);
    const search = screen.getByRole("searchbox", { name: "Search requests" });
    fireEvent.change(search, { target: { value: "tkt-259" } });
    expect(screen.getByRole("link", { name: "TKT-259" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "RMA-15" })).toBeNull();
    fireEvent.change(search, { target: { value: "too late" } });
    expect(screen.getByRole("link", { name: "RMA-15" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "TKT-259" })).toBeNull();
    fireEvent.change(search, { target: { value: "nothing like this" } });
    expect(screen.getByText("No requests here.")).toBeTruthy();
  });

  it("shows waiting requests with a stats strip", () => {
    list([request(), request({ id: "r2", action: "return.replace", amountInCentavos: 10_000 })]);
    expect(screen.getByText("Refund ·", { exact: false })).toBeTruthy();
    expect(screen.getByText("₱499.00")).toBeTruthy();
    expect(screen.getByText("Oldest 25 min")).toBeTruthy();
  });

  it("declines optimistically and rolls back with the reason when the server refuses", async () => {
    vi.mocked(decideApproval).mockResolvedValue({ ok: false, reason: "Approval request was not found." });
    list([request({ action: "return.replace", amountInCentavos: 0 })]);
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    const dialog = screen.getByRole("alertdialog");
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Not eligible" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Decline request" }));
    await waitFor(() => expect(decideApproval).toHaveBeenCalledWith("Returns", "r1", "decline", "Not eligible"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Approval request was not found."));
    await waitFor(() => expect(screen.getByRole("button", { name: "Decline" })).toBeTruthy());
  });

  it("does not approve a refund optimistically: it waits for the server", async () => {
    let finish!: (v: { ok: true }) => void;
    vi.mocked(decideApproval).mockReturnValue(new Promise((resolve) => { finish = resolve as never; }) as never);
    list([request()]);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Approve request" }));
    await screen.findByText("Approving…");
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.queryAllByText(/^Approved by/)).toHaveLength(0);
    finish({ ok: true });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it("lets a Manager-level Role finish a request left waiting for the old CEO step, and gives an unknown Role no buttons", () => {
    list([request({ status: "waiting-ceo", amountInCentavos: 500_001 })]);
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
    cleanup();
    list([request()], null);
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("filters by tab", () => {
    list([request(), request({ id: "r3", status: "declined", declineReason: "No" })]);
    fireEvent.click(screen.getByRole("tab", { name: "Declined" }));
    expect(screen.getByText("Declined: No")).toBeTruthy();
  });
});

describe("Role strips on the Dashboard", () => {
  it("shows each Role its own strip", () => {
    const { unmount } = render(<RoleStrip role="manager" requests={[request()]} now={NOW} />);
    expect(screen.getByText("1 approval waiting for you")).toBeTruthy();
    unmount();
    render(<RoleStrip role="staff" requests={[request()]} now={NOW} />);
    expect(screen.getByText("My work today")).toBeTruthy();
    cleanup();
    render(<RoleStrip role={shopRole("Admin")} requests={[]} now={NOW} />);
    expect(screen.getByText("No approvals waiting")).toBeTruthy();
  });
});

describe("Approvals by type", () => {
  const list = (requests: ApprovalView[], role: "staff" | "manager" | null = "manager", initialKind?: "refund") =>
    render(<ApprovalsList requests={requests} role={role} now={NOW} initialKind={initialKind} />);
  // Manual payment proofs are retired (#826): a cancellation stands in for an Order-targeted request under another Module.
  const payment = request({ id: "p1", action: "order.cancel-after-dispatch", module: "Fulfilment", targetId: "1046", amountInCentavos: 0 });

  it("sorts each action into its type", () => {
    expect(["return.refund", "order.cancel-after-dispatch", "order.cancel-settle", "write-off", "return.replace", "product.price"].map(a => kindOf(a as never)))
      .toEqual(["refund", "cancellation", "cancellation", "write-off", "return", "price"]);
  });

  it("groups rows under a heading per type, with counts on the type filter", () => {
    list([request(), payment]);
    expect(screen.getByRole("region", { name: "Refunds" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Cancellations" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "ID checks" })).toBeNull();
    openDropdown("Type");
    expect(dropdownChoice("Refunds (1)")).toBeTruthy();
  });

  it("opens by Priority: waiting first, the most money first, then the oldest", () => {
    list([
      request({ id: "a", targetId: "11", amountInCentavos: 10_000, requestedAt: "2026-11-10T00:00:00Z" }),
      request({ id: "b", targetId: "12", amountInCentavos: 90_000, requestedAt: "2026-11-14T00:00:00Z" }),
      request({ id: "c", targetId: "13", amountInCentavos: 10_000, requestedAt: "2026-11-01T00:00:00Z" }),
    ]);
    const targets = () => within(screen.getByRole("region", { name: "Refunds" })).getAllByRole("link").map((l) => l.textContent).filter((t) => /^RMA-1[123]$/.test(t ?? ""));
    expect(targets()).toEqual(["RMA-12", "RMA-13", "RMA-11"]);
    chooseSort("Newest");
    expect(targets()).toEqual(["RMA-12", "RMA-11", "RMA-13"]);
  });

  it("narrows to one type", () => {
    list([request(), payment]);
    chooseFilter("Type", /^Cancellations/);
    expect(screen.getByRole("region", { name: "Cancellations" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Refunds" })).toBeNull();
    chooseFilter("Type", /^Refunds/);
    expect(screen.getByRole("region", { name: "Refunds" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Cancellations" })).toBeNull();
  });

  it("links an Order request to its Order, and the whole card opens it", () => {
    list([payment], "staff");
    expect(screen.getByRole("link", { name: "BR-1046" }).getAttribute("href")).toBe("/orders/1046");
    expect(screen.getByRole("link", { name: "BR-1046" }).className).toContain("after:inset-0");
  });

  it("decides an Order request under its own Module, not Returns", async () => {
    vi.mocked(decideApproval).mockResolvedValue({ ok: true } as never);
    list([payment]);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Approve request" }));
    await waitFor(() => expect(decideApproval).toHaveBeenCalledWith("Fulfilment", "p1", "approve"));
  });
});

describe("a decide-return request on the Approvals list", () => {
  it("sends the Manager to the Return to pick the outcome, with no Approve button", () => {
    render(<ApprovalsList requests={[request({ action: "return.decide", reason: "Photos match" })]} role="manager" now={NOW} />);
    expect(screen.getByText(/Decide return/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Return to decide" }).getAttribute("href")).toBe("/refund-requests/15");
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("sends the Manager to the Return to review a Lot-check rejection", () => {
    render(<ApprovalsList requests={[request({ action: "return.reopen", reason: "Photo shows lot 24A-118" })]} role="manager" now={NOW} />);
    expect(screen.getByText(/Review Lot check rejection/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Return to review" }).getAttribute("href")).toBe("/refund-requests/15");
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });
});

describe("Escalated Tickets on the Approvals list", () => {
  const escalation = (o: Partial<Parameters<typeof escalationToView>[0]> = {}) => escalationToView({
    id: 107, ticketId: 259, reason: "food_safety", note: "Mould on the halaya", escalatedByName: "Fitz Martin",
    at: new Date("2026-11-15T09:00:00Z"), resolution: null, resolutionNote: null, resolvedByName: null, ...o,
  });
  const list = (requests: ApprovalView[]) => render(<ApprovalsList requests={requests} role="manager" now={NOW} />);

  it("maps open, taken and sent-back escalations to waiting, approved and declined", () => {
    expect(escalation()).toMatchObject({ id: "esc-107", action: "escalation", status: "waiting-escalation", targetId: "259", requesterName: "Fitz Martin", reason: "Food safety or possible illness: Mould on the halaya" });
    expect(escalation({ resolution: "taken", resolvedByName: "Gina" })).toMatchObject({ status: "approved", managerName: "Gina" });
    expect(escalation({ resolution: "sent_back", resolvedByName: "Gina", resolutionNote: "Replace it" })).toMatchObject({ status: "declined", declineReason: "Sent back by Gina: Replace it" });
    expect(kindOf("escalation")).toBe("escalation");
  });

  it("waits under Escalations with an Open Ticket link, no amount and no Approve or Decline", () => {
    list([escalation(), request()]);
    const section = screen.getByRole("region", { name: "Escalations" });
    expect(within(section).getByText("Escalated ticket ·", { exact: false })).toBeTruthy();
    expect(within(section).getByRole("link", { name: "Open Ticket" }).getAttribute("href")).toBe("/tickets/259");
    expect(within(section).queryByText("₱0")).toBeNull();
    expect(within(section).queryByRole("button", { name: "Approve" })).toBeNull();
    expect(within(section).queryByRole("button", { name: "Decline" })).toBeNull();
    expect(screen.getByText("2", { selector: "p" })).toBeTruthy();
  });

  it("shows who took it, or who sent it back and why", () => {
    list([escalation({ resolution: "taken", resolvedByName: "Gina" })]);
    fireEvent.click(screen.getByRole("tab", { name: /Approved/ }));
    expect(screen.getByText("Taken by Gina")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View" }).getAttribute("href")).toBe("/tickets/259");
  });
});
