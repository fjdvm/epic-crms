// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { CancelReasonField, useCancelReason, type CancelReason } from "@/features/orders/cancel-reason-field";
import { draftCancelReason } from "@/features/orders/cancel-reason-ai";

vi.mock("@/features/orders/cancel-reason-ai", () => ({ draftCancelReason: vi.fn() }));
afterEach(() => { cleanup(); vi.mocked(draftCancelReason).mockReset(); });

let latest: CancelReason;
function Harness() {
  const { reason, setReason } = useCancelReason();
  latest = reason;
  return <CancelReasonField id="r" orderId={9} kind="cancel" value={reason} onChange={setReason} />;
}

it("✨ turns the typed note into a reason, marks it AI-drafted, and Undo brings the note back", async () => {
  vi.mocked(draftCancelReason).mockResolvedValue({ ok: true, reason: "We're sorry, we can't deliver to your area." });
  render(<Harness />);
  const field = screen.getByLabelText(/Reason/) as HTMLTextAreaElement;
  fireEvent.change(field, { target: { value: "outside area" } });
  fireEvent.click(screen.getByRole("button", { name: "Write a reason with AI" }));
  await waitFor(() => expect(field.value).toBe("We're sorry, we can't deliver to your area."));
  expect(draftCancelReason).toHaveBeenCalledWith(9, "cancel", "outside area");
  expect(latest.aiDrafted).toBe(true);
  expect(await screen.findByText(/AI draft\. Check it before you send/)).toBeTruthy();

  fireEvent.change(field, { target: { value: "We're sorry, we can't deliver to Pasig yet." } });
  expect(latest.aiDrafted).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Undo AI draft" }));
  expect(field.value).toBe("outside area");
  expect(latest.aiDrafted).toBe(false);
});

it("says plainly when AI cannot write a reason, and keeps what was typed", async () => {
  vi.mocked(draftCancelReason).mockResolvedValue({ ok: false, reason: "AI couldn't write a reason right now. Write it by hand." });
  render(<Harness />);
  const field = screen.getByLabelText(/Reason/) as HTMLTextAreaElement;
  fireEvent.change(field, { target: { value: "my words" } });
  fireEvent.click(screen.getByRole("button", { name: "Write a reason with AI" }));
  expect(await screen.findByText("AI couldn't write a reason right now. Write it by hand.")).toBeTruthy();
  expect(field.value).toBe("my words");
  expect(latest.aiDrafted).toBe(false);
});

it("clearing an AI draft makes the next words the person's own", async () => {
  vi.mocked(draftCancelReason).mockResolvedValue({ ok: true, reason: "Drafted." });
  render(<Harness />);
  const field = screen.getByLabelText(/Reason/) as HTMLTextAreaElement;
  fireEvent.click(screen.getByRole("button", { name: "Write a reason with AI" }));
  await waitFor(() => expect(latest.aiDrafted).toBe(true));
  fireEvent.change(field, { target: { value: "" } });
  fireEvent.change(field, { target: { value: "Mine" } });
  expect(latest).toEqual({ text: "Mine", aiDrafted: false });
});
