// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { CancelReasonField, useCancelReason, type CancelReason } from "@/features/orders/cancel-reason-field";
import { draftCancelReason } from "@/features/orders/cancel-reason-ai";
import {
  CANCEL_REASONS, cancelReasonReady, composeCancelReason, parseCancelReason, validShopCancelReason,
} from "@/features/orders/cancel-reasons";

vi.mock("@/features/orders/cancel-reason-ai", () => ({ draftCancelReason: vi.fn() }));
afterEach(() => { cleanup(); vi.mocked(draftCancelReason).mockReset(); });

let latest: CancelReason;
let ready: boolean;
function Harness() {
  const { reason, setReason, filled } = useCancelReason();
  latest = reason;
  ready = filled;
  return <CancelReasonField id="r" orderId={9} kind="cancel" value={reason} onChange={setReason} />;
}

const note = () => screen.getByLabelText(/Note/) as HTMLTextAreaElement;

it("keeps the same reason list as the storefront", () => {
  expect(CANCEL_REASONS.map((r) => [r.code, r.label])).toEqual([
    ["customer-asked", "Customer asked to cancel"],
    ["address", "Wrong or incomplete address"],
    ["courier", "Courier problem"],
    ["stock", "Item damaged or out of stock"],
    ["payment", "Payment problem"],
    ["other", "Other"],
  ]);
});

it("sends nothing until a reason is picked; the reason and note travel as one text", () => {
  render(<Harness />);
  expect(ready).toBe(false);
  fireEvent.click(screen.getByRole("radio", { name: "Courier problem" }));
  expect(ready).toBe(true);
  expect(latest.text).toBe("Courier problem");
  fireEvent.change(note(), { target: { value: "Rider cancelled twice" } });
  expect(latest).toMatchObject({ code: "courier", note: "Rider cancelled twice", text: "Courier problem: Rider cancelled twice" });
});

it("Other needs a note", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("radio", { name: "Other" }));
  expect(ready).toBe(false);
  fireEvent.change(note(), { target: { value: "Shop closed for a typhoon" } });
  expect(ready).toBe(true);
});

it("✨ writes the note, marks it AI-drafted, and Undo brings the typed note back", async () => {
  vi.mocked(draftCancelReason).mockResolvedValue({ ok: true, reason: "We're sorry, we can't deliver to your area." });
  render(<Harness />);
  fireEvent.click(screen.getByRole("radio", { name: "Wrong or incomplete address" }));
  fireEvent.change(note(), { target: { value: "outside area" } });
  fireEvent.click(screen.getByRole("button", { name: "Write a note with AI" }));
  await waitFor(() => expect(note().value).toBe("We're sorry, we can't deliver to your area."));
  expect(draftCancelReason).toHaveBeenCalledWith(9, "cancel", "outside area");
  expect(latest.aiDrafted).toBe(true);
  expect(latest.text).toBe("Wrong or incomplete address: We're sorry, we can't deliver to your area.");

  fireEvent.click(await screen.findByRole("button", { name: "Undo AI draft" }));
  expect(note().value).toBe("outside area");
  expect(latest.aiDrafted).toBe(false);
});

it("says plainly when AI cannot write a note, and keeps what was typed", async () => {
  vi.mocked(draftCancelReason).mockResolvedValue({ ok: false, reason: "AI couldn't write a reason right now. Write it by hand." });
  render(<Harness />);
  fireEvent.change(note(), { target: { value: "my words" } });
  fireEvent.click(screen.getByRole("button", { name: "Write a note with AI" }));
  expect(await screen.findByText("AI couldn't write a reason right now. Write it by hand.")).toBeTruthy();
  expect(note().value).toBe("my words");
  expect(latest.aiDrafted).toBe(false);
});

it("clearing an AI draft makes the next words the person's own", async () => {
  vi.mocked(draftCancelReason).mockResolvedValue({ ok: true, reason: "Drafted." });
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "Write a note with AI" }));
  await waitFor(() => expect(latest.aiDrafted).toBe(true));
  fireEvent.change(note(), { target: { value: "" } });
  fireEvent.change(note(), { target: { value: "Mine" } });
  expect(latest).toMatchObject({ note: "Mine", aiDrafted: false });
});

it("reads a stored reason back, and the server accepts only listed reasons", () => {
  expect(parseCancelReason(composeCancelReason("courier", "No rider"))).toEqual({ code: "courier", label: "Courier problem", note: "No rider" });
  expect(parseCancelReason("Customer asked to cancel")).toMatchObject({ code: "customer-asked", note: "" });
  expect(validShopCancelReason("Other")).toBe(false);
  expect(validShopCancelReason("Other: Typhoon")).toBe(true);
  expect(validShopCancelReason("Changed my mind")).toBe(false);
  expect(cancelReasonReady("stock", "x".repeat(600))).toBe(false);
});
