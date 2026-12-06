// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ReturnLots } from "@/features/returns/return-lots";
import type { ReturnItem } from "@/features/returns/returns";
import type { ReturnLotCheck } from "@/lib/storefront";

const actions = vi.hoisted(() => ({ changeLotCode: vi.fn(), retryReturnWriteOff: vi.fn() }));
vi.mock("@/features/returns/lot-actions", () => actions);

const items: ReturnItem[] = [
  { orderLineId: 1, product: "Ube Jam", size: "500g", quantity: 1, price: 30000, lotCode: "UBE-261205-02" },
  { orderLineId: 2, product: "Ube Halaya", size: "200g", quantity: 2, price: 20000, lotCode: "NOPE-1" },
];
const checks: ReturnLotCheck[] = [
  { orderLineId: 1, lotCode: "UBE-261205-02", result: "found", expiryDate: "2027-05-13" },
  { orderLineId: 2, lotCode: "NOPE-1", result: "not-found" },
];

beforeEach(() => { actions.changeLotCode.mockReset(); actions.retryReturnWriteOff.mockReset(); });
afterEach(cleanup);

it("shows each item's lot code and whether IMS has it, and a checking state before IMS answers", () => {
  const { rerender } = render(<ReturnLots id={7} status="requested" items={items} checks={undefined} role="staff" />);
  expect(screen.getByText("UBE-261205-02")).toBeTruthy();
  expect(screen.getAllByText("Checking IMS…")).toHaveLength(2);
  rerender(<ReturnLots id={7} status="requested" items={items} checks={checks} role="staff" />);
  expect(screen.getByText(/Found in IMS · exp/)).toBeTruthy();
  expect(screen.getByText("Not found in IMS")).toBeTruthy();
  rerender(<ReturnLots id={7} status="requested" items={items} checks={null} role="staff" />);
  expect(screen.getAllByText("IMS not reachable")).toHaveLength(2);
});

it("shows a corrected lot code at once, and rolls it back with the reason when the storefront refuses", async () => {
  let answer!: (value: unknown) => void;
  actions.changeLotCode.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  render(<ReturnLots id={7} status="requested" items={items} checks={checks} role="staff" />);
  fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[1]);
  fireEvent.change(screen.getByLabelText("Lot code for Ube Halaya"), { target: { value: "ubh-261204-01" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByText("UBH-261204-01")).toBeTruthy();
  expect(actions.changeLotCode).toHaveBeenCalledWith(7, 2, "UBH-261204-01");
  answer({ ok: false, reason: "A declined Return's lot codes can no longer change." });
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("The lot code was not changed: A declined Return's lot codes can no longer change."));
  expect(screen.getByText("NOPE-1")).toBeTruthy();
  expect(screen.queryByText("UBH-261204-01")).toBeNull();
});

it("locks a written-off item, shows its IMS write-off, and offers Retry only to a Manager when IMS refused", () => {
  const sent = [{ ...items[0], imsWriteOff: { state: "sent" as const, number: "SWO-2026-0010", error: null } },
    { ...items[1], imsWriteOff: { state: "failed" as const, number: null, error: "Lot NOPE-1 is not in the shop Warehouse." } }];
  const { rerender } = render(<ReturnLots id={7} status="refunded" items={sent} checks={checks} role="manager" />);
  expect(screen.getByText("SWO-2026-0010 · Pending in IMS")).toBeTruthy();
  expect(screen.getByText("Not sent: Lot NOPE-1 is not in the shop Warehouse.")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Edit" })).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Retry write-off" })).toBeTruthy();
  rerender(<ReturnLots id={7} status="refunded" items={sent} checks={checks} role="staff" />);
  expect(screen.queryByRole("button", { name: "Retry write-off" })).toBeNull();
  expect(screen.getByText("A Manager can retry the write-off.")).toBeTruthy();
  rerender(<ReturnLots id={7} status="declined" items={items} checks={checks} role="manager" />);
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
});
