// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ReturnLots } from "@/features/returns/return-lots";
import type { ReturnItem } from "@/features/returns/returns";
import type { ReturnLotCheck } from "@/lib/storefront";

const actions = vi.hoisted(() => ({ retryReturnWriteOff: vi.fn() }));
vi.mock("@/features/returns/lot-actions", () => actions);

const items: ReturnItem[] = [
  { orderLineId: 1, product: "Ube Jam", size: "500g", quantity: 1, price: 30000, lotCode: "UBE-261205-02" },
  { orderLineId: 2, product: "Ube Halaya", size: "200g", quantity: 2, price: 20000, lotCode: "NOPE-1" },
];
const checks: ReturnLotCheck[] = [
  { orderLineId: 1, lotCode: "UBE-261205-02", result: "found", expiryDate: "2027-05-13" },
  { orderLineId: 2, lotCode: "NOPE-1", result: "not-found" },
];

beforeEach(() => { actions.retryReturnWriteOff.mockReset(); });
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

it("never offers an Edit: only the Customer enters lot codes (owner's decision, 2026-12-08)", () => {
  for (const role of ["staff", "manager"] as const) {
    const { unmount } = render(<ReturnLots id={7} status="requested" items={items} checks={checks} role={role} />);
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    unmount();
  }
});

it("shows each IMS write-off, and offers Retry only to a Manager when IMS refused", () => {
  const sent = [{ ...items[0], imsWriteOff: { state: "sent" as const, number: "SWO-2026-0010", error: null } },
    { ...items[1], imsWriteOff: { state: "failed" as const, number: null, error: "Lot NOPE-1 is not in the shop Warehouse." } }];
  const { rerender } = render(<ReturnLots id={7} status="refunded" items={sent} checks={checks} role="manager" />);
  expect(screen.getByText("SWO-2026-0010 · Pending in IMS")).toBeTruthy();
  expect(screen.getByText("Not sent: Lot NOPE-1 is not in the shop Warehouse.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Retry write-off" })).toBeTruthy();
  rerender(<ReturnLots id={7} status="refunded" items={sent} checks={checks} role="staff" />);
  expect(screen.queryByRole("button", { name: "Retry write-off" })).toBeNull();
  expect(screen.getByText("A Manager can retry the write-off.")).toBeTruthy();
});

it("shows when the Customer's expiry date does not match IMS, and says so when it matches (owner's decision, 2026-12-11)", () => {
  const one = [items[0]];
  const { rerender } = render(<ReturnLots id={7} status="declined" items={one} role="staff"
    checks={[{ orderLineId: 1, lotCode: "UBE-261205-02", result: "expiry-mismatch", expiryDate: "2028-03-01", customerExpiryDate: "2026-12-15" }]} />);
  const mismatch = screen.getByText(/Expiry does not match IMS/).textContent!;
  expect(mismatch).toMatch(/Customer .*15.*2026/);
  expect(mismatch).toMatch(/IMS .*2028/);
  rerender(<ReturnLots id={7} status="requested" items={one} role="staff"
    checks={[{ orderLineId: 1, lotCode: "UBE-261205-02", result: "found", expiryDate: "2028-03-01", customerExpiryDate: "2028-03-01" }]} />);
  expect(screen.getByText(/Found in IMS · exp .* · matches/)).toBeTruthy();
});

it("reads a result it does not know as IMS not reachable, never as found", () => {
  render(<ReturnLots id={7} status="requested" items={[items[0]]} role="staff"
    checks={[{ orderLineId: 1, lotCode: "UBE-261205-02", result: "something-new" as ReturnLotCheck["result"] }]} />);
  expect(screen.getByText("IMS not reachable")).toBeTruthy();
});
