// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { LossWriteOffsCard } from "@/features/orders/loss-write-offs-card";
import { retryLossWriteOff } from "@/features/orders/loss-write-off-actions";
import type { LossWriteOffItem } from "@/lib/storefront";

vi.mock("@/features/orders/loss-write-off-actions", () => ({ retryLossWriteOff: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const failed: LossWriteOffItem = { orderLineId: 11, productName: "Ube Jam 250g", quantity: 1, state: "failed", number: null, error: "IMS could not be reached. Retry the write-off." };
const sent: LossWriteOffItem = { orderLineId: 12, productName: "Halaya tub L", quantity: 2, state: "sent", number: "SWO-2026-0007", error: null };

it("shows each written-off line's write-off: sent with its IMS number, failed with why", () => {
  render(<LossWriteOffsCard orderId={7} items={[failed, sent]} role="manager" />);
  expect(screen.getByRole("region", { name: "Company loss in IMS" })).toBeTruthy();
  expect(screen.getByText("SWO-2026-0007 · Pending in IMS")).toBeTruthy();
  expect(screen.getByText("Failed: IMS could not be reached. Retry the write-off.")).toBeTruthy();
  expect(screen.getByText(/The refund stands/)).toBeTruthy();
});

it("Staff are told a Manager retries; nothing to retry when every line is sent", () => {
  render(<LossWriteOffsCard orderId={7} items={[failed]} role="staff" />);
  expect(screen.queryByRole("button", { name: /Retry write-off/ })).toBeNull();
  expect(screen.getByText("A Manager can retry the write-off.")).toBeTruthy();
  cleanup();
  render(<LossWriteOffsCard orderId={7} items={[sent]} role="manager" />);
  expect(screen.queryByRole("button", { name: /Retry write-off/ })).toBeNull();
});

it("a Manager's Retry waits for IMS, then shows the write-off sent", async () => {
  let resolve!: (value: Awaited<ReturnType<typeof retryLossWriteOff>>) => void;
  vi.mocked(retryLossWriteOff).mockImplementation(() => new Promise((r) => { resolve = r; }));
  render(<LossWriteOffsCard orderId={7} items={[failed]} role="manager" />);
  const retry = screen.getByRole("button", { name: "Retry write-off" }) as HTMLButtonElement;
  fireEvent.click(retry);
  expect(retry.disabled).toBe(true);
  expect(retryLossWriteOff).toHaveBeenCalledWith(7);
  resolve({ ok: true, items: [{ ...failed, state: "sent", number: "SWO-2026-0008", error: null }] });
  expect(await screen.findByText("SWO-2026-0008 · Pending in IMS")).toBeTruthy();
  expect(screen.queryByText(/The refund stands/)).toBeNull();
});

it("a refused Retry keeps the line failed and says why", async () => {
  vi.mocked(retryLossWriteOff).mockResolvedValue({ ok: false, reason: "The write-off could not be sent to IMS. Retry it." });
  render(<LossWriteOffsCard orderId={7} items={[failed]} role="manager" />);
  fireEvent.click(screen.getByRole("button", { name: "Retry write-off" }));
  expect((await screen.findByRole("alert")).textContent).toBe("The write-off could not be sent to IMS. Retry it.");
  expect(screen.getByText(/^Failed:/)).toBeTruthy();
});
