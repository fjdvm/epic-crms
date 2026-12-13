// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { decideApproval } from "@/features/approvals/actions";
import { CancelDispatched, CancellationNote } from "@/features/orders/cancel-dispatched";
import { requestDispatchedCancellation, settleDispatchedCancellation } from "@/features/orders/cancellation-actions";
import type { CancellationState } from "@/features/orders/cancellation-state";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/features/orders/cancellation-actions", () => ({ requestDispatchedCancellation: vi.fn(), settleDispatchedCancellation: vi.fn() }));
vi.mock("@/features/approvals/actions", () => ({ decideApproval: vi.fn() }));
vi.mock("@/features/files/client", () => ({ uploadFile: vi.fn(async () => ({ ok: true, reference: "ref-1" })) }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const state = (status: CancellationState["status"], extra: Partial<CancellationState> = {}): CancellationState => ({
  requestId: "r1", status, reason: "Wrong address", declineReason: null, stockOutcome: null, refundMethod: null, requestedBy: "Ana", feeKept: null, refundAmount: null, ...extra,
});
const view = (role: "staff" | "manager" | null, s: CancellationState | null, paymentMethod = "gcash") =>
  render(<CancelDispatched id={7} total={115_000} paymentMethod={paymentMethod} role={role} state={s} />);
const never = () => new Promise<never>(() => {});

it("Staff see Request approval, and the request shows a spinner at once and waits for the server", async () => {
  vi.mocked(requestDispatchedCancellation).mockImplementation(never);
  view("staff", null);
  fireEvent.click(screen.getByRole("button", { name: "Request approval…" }));
  const send = screen.getByRole("button", { name: "Send request" }) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: "Wrong or incomplete address" }));
  fireEvent.change(screen.getByLabelText(/Note/), { target: { value: "No such street" } });
  fireEvent.click(send);
  expect((await screen.findByRole("button", { name: "Sending…" })).getAttribute("aria-busy")).toBe("true");
  expect(requestDispatchedCancellation).toHaveBeenCalledWith(7, "Wrong or incomplete address: No such street", false);
});

it("a refused request says why", async () => {
  vi.mocked(requestDispatchedCancellation).mockResolvedValue({ ok: false, reason: "Only a dispatched Order can be cancelled." });
  view("staff", null);
  fireEvent.click(screen.getByRole("button", { name: "Request approval…" }));
  fireEvent.click(screen.getByRole("radio", { name: "Courier problem" }));
  fireEvent.click(screen.getByRole("button", { name: "Send request" }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Only a dispatched Order can be cancelled."));
});

it("shows Waiting for approval to Staff, the decision dialog to a Manager, and nothing to Admin or the CEO", () => {
  view("staff", state("waiting-manager"));
  expect(screen.getByText("Waiting for approval")).toBeTruthy();
  cleanup();
  view("manager", state("waiting-manager"));
  expect(screen.getByRole("button", { name: "Review cancellation…" })).toBeTruthy();
  cleanup();
  view(null, null);
  expect(screen.queryByRole("button")).toBeNull();
});

it("the Manager's decline needs a reason and waits for the server", async () => {
  vi.mocked(decideApproval).mockImplementation(never);
  view("manager", state("waiting-manager"));
  fireEvent.click(screen.getByRole("button", { name: "Review cancellation…" }));
  expect(screen.getByText(/A refund of ₱1,150.00 opens/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText(/Decline/));
  const decline = screen.getByRole("button", { name: "Decline" }) as HTMLButtonElement;
  expect(decline.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Parcel is at the door" } });
  fireEvent.click(decline);
  expect(await screen.findByRole("button", { name: "Declining…" })).toBeTruthy();
  expect(decideApproval).toHaveBeenCalledWith("Fulfilment", "r1", "decline", "Parcel is at the door");
});

it("settling a prepaid Order opens its refund to send by hand; Cash on Delivery has no refund", async () => {
  vi.mocked(settleDispatchedCancellation).mockResolvedValue({ ok: false, reason: "IMS did not confirm" });
  view("manager", state("approved"));
  fireEvent.click(screen.getByRole("button", { name: "Refund and settle stock…" }));
  expect(screen.queryByLabelText("Refund proof")).toBeNull();
  expect(screen.getByText(/A refund of ₱1,150.00 opens/)).toBeTruthy();
  expect((screen.getByRole("button", { name: "Cancel order" }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByLabelText(/Write off/));
  fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));
  await waitFor(() => expect(settleDispatchedCancellation).toHaveBeenCalledWith(7, "r1", "write-off"));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("IMS did not confirm"));
  cleanup();
  view("manager", state("approved"), "cash-on-delivery");
  fireEvent.click(screen.getByRole("button", { name: "Refund and settle stock…" }));
  expect((screen.getByRole("button", { name: "Cancel order" }) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByText(/no refund/i)).toBeTruthy();
});

it("a declined request shows its reason and offers no new request", () => {
  const declined = state("declined", { declineReason: "Parcel is at the door" });
  view("staff", declined);
  expect(screen.queryByRole("button")).toBeNull();
  cleanup();
  render(<CancellationNote state={declined} />);
  expect(screen.getByRole("note").textContent).toContain("Parcel is at the door");
});

it("after a Customer-caused failed delivery, Settle and Decide show the refund without the delivery fee", async () => {
  vi.mocked(settleDispatchedCancellation).mockResolvedValue({ ok: true } as never);
  const feeKept = { reason: "Customer not home", amount: 12_000 };
  view("manager", state("approved", { feeKept }));
  fireEvent.click(screen.getByRole("button", { name: "Refund and settle stock…" }));
  expect(screen.getByText("A refund of ₱1,030.00 opens. Send it by hand to the Customer's account, then mark it Refunded on the Order. The delivery fee of ₱120.00 is kept: Customer not home.")).toBeTruthy();
  cleanup();
  view("manager", state("waiting-manager", { feeKept }));
  fireEvent.click(screen.getByRole("button", { name: "Review cancellation…" }));
  expect(screen.getByText(/A refund of ₱1,030.00 opens.*The delivery fee of ₱120.00 is kept: Customer not home\./)).toBeTruthy();
});

it("with no fee kept, Settle still refunds the full total; Cash on Delivery shows no fee line", () => {
  view("manager", state("approved"));
  fireEvent.click(screen.getByRole("button", { name: "Refund and settle stock…" }));
  expect(screen.getByText(/A refund of ₱1,150.00 opens/)).toBeTruthy();
  expect(screen.queryByText(/is kept/)).toBeNull();
  cleanup();
  view("manager", state("approved", { feeKept: { reason: "Customer not home", amount: 12_000 } }), "cash-on-delivery");
  fireEvent.click(screen.getByRole("button", { name: "Refund and settle stock…" }));
  expect(screen.getByText(/no refund/i)).toBeTruthy();
  expect(screen.queryByText(/is kept/)).toBeNull();
});

it("the dialogs show what is really refunded after earlier refunds, and nothing when nothing is left", async () => {
  view("manager", state("approved", { refundAmount: 50_000 }));
  fireEvent.click(screen.getByRole("button", { name: "Refund and settle stock…" }));
  expect(screen.getByText(/A refund of ₱500.00 opens/)).toBeTruthy();
  cleanup();
  view("manager", state("approved", { refundAmount: 0, feeKept: { reason: "Customer not home", amount: 12_000 } }));
  fireEvent.click(screen.getByRole("button", { name: "Refund and settle stock…" }));
  expect(screen.getByText("Nothing is left to refund: earlier refunds already returned what was paid. The delivery fee of ₱120.00 is kept: Customer not home.")).toBeTruthy();
});

it("goods that never came back need the Manager's reason, then settle as a written-off company loss", async () => {
  vi.mocked(settleDispatchedCancellation).mockImplementation(never);
  view("manager", state("approved"));
  fireEvent.click(screen.getByRole("button", { name: "Refund and settle stock…" }));
  expect(screen.queryByText(/company loss/)).toBeNull();
  fireEvent.click(screen.getByLabelText(/Never came back/));
  expect(screen.getByText(/IMS records the goods as a company loss/)).toBeTruthy();
  const confirm = screen.getByRole("button", { name: "Cancel order" }) as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  fireEvent.click(screen.getByLabelText("Kept by the rider"));
  expect(confirm.disabled).toBe(false);
  fireEvent.click(confirm);
  // Money and stock: it waits for the server with a spinner.
  expect((await screen.findByRole("button", { name: "Cancelling…" })).getAttribute("aria-busy")).toBe("true");
  expect(settleDispatchedCancellation).toHaveBeenCalledWith(7, "r1", "write-off", undefined, {}, "kept-by-rider");
});
