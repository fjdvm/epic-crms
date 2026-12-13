// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { deliverOrder, startPreparing } from "@/features/orders/actions";
import { BulkCheckbox, BulkMoveBar, bulkKindOf, runEach, useBulkSelection, type BulkOrder } from "@/features/orders/bulk-moves";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/features/orders/actions", () => ({ startPreparing: vi.fn(), deliverOrder: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const LINK = "https://share.lalamove.com/abc";
const toPack = (id: number): BulkOrder => ({ id, status: "paid", paymentMethod: "gcash" });
const outForDelivery = (id: number, extra: Partial<BulkOrder> = {}): BulkOrder => ({ id, status: "dispatched", paymentMethod: "gcash", trackingUrl: LINK, ...extra });

describe("which Orders can move in bulk (owner's request, 2026-12-13)", () => {
  it("packs a To pack Order and marks an online-paid dispatched Order with a courier link delivered", () => {
    expect(bulkKindOf(toPack(1))).toBe("pack");
    expect(bulkKindOf(outForDelivery(2))).toBe("deliver");
  });

  it("leaves out dispatch, Cash on Delivery, an open failed delivery, a missing link and a move still saving", () => {
    expect(bulkKindOf({ id: 3, status: "preparing", paymentMethod: "gcash" })).toBeNull();
    expect(bulkKindOf(outForDelivery(4, { paymentMethod: "cash-on-delivery" }))).toBeNull();
    expect(bulkKindOf(outForDelivery(5, { failedOpen: true }))).toBeNull();
    expect(bulkKindOf(outForDelivery(6, { trackingUrl: null }))).toBeNull();
    expect(bulkKindOf(outForDelivery(7, { trackingUrl: "not a link" }))).toBeNull();
    expect(bulkKindOf({ ...toPack(8), saving: true })).toBeNull();
    expect(bulkKindOf({ id: 9, status: "delivered", paymentMethod: "gcash" })).toBeNull();
  });

  it("runs each Order's own action and names every one the server refused", async () => {
    const run = vi.fn(async (id: number) => (id === 2 ? { ok: false as const, reason: "The Customer asked to cancel." } : { ok: true as const }));
    expect(await runEach([toPack(1), toPack(3)], run, "packed")).toEqual({ ok: true });
    expect(await runEach([toPack(1), toPack(2), toPack(3)], run, "packed"))
      .toEqual({ ok: false, reason: "2 of 3 packed. Not moved: #2: The Customer asked to cancel." });
    expect(run.mock.calls.map(([id]) => id)).toEqual([1, 3, 1, 2, 3]);
  });
});

function Harness({ orders, onMove }: { orders: BulkOrder[]; onMove: (id: number, status: string) => void }) {
  const selection = useBulkSelection(orders);
  return (
    <>
      <BulkMoveBar selection={selection} onMove={onMove} />
      {orders.map((o) => <BulkCheckbox key={o.id} order={o} selection={selection} />)}
    </>
  );
}

describe("the bulk bar", () => {
  it("shows nothing when no Order here can move in bulk", () => {
    const { container } = render(<Harness orders={[{ id: 3, status: "preparing", paymentMethod: "gcash" }]} onMove={vi.fn()} />);
    expect(container.textContent).toBe("");
  });

  it("Select all ticks every movable Order and offers one button per move, with checkboxes only on those Orders", () => {
    render(<Harness orders={[toPack(1), toPack(2), outForDelivery(3), { id: 4, status: "preparing", paymentMethod: "gcash" }]} onMove={vi.fn()} />);
    expect(screen.queryByRole("checkbox", { name: "Select Order #4" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    expect(screen.getByText("3 Orders selected")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pack 2 Orders" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mark 1 Order delivered" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("button", { name: /^Pack/ })).toBeNull();
  });

  it("packs the ticked Orders after the confirm, shows them moved at once, and refreshes", async () => {
    vi.mocked(startPreparing).mockResolvedValue({ ok: true, order: { id: 1, status: "preparing", deliveryFeeInCentavos: null } });
    const onMove = vi.fn();
    render(<Harness orders={[toPack(1), toPack(2), toPack(5)]} onMove={onMove} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Order #1" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Order #5" }));
    fireEvent.click(screen.getByRole("button", { name: "Pack 2 Orders" }));
    expect(screen.getByText(/#1, #5/)).toBeTruthy();
    expect(startPreparing).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Pack 2 Orders" }).at(-1)!); });
    expect(onMove.mock.calls).toEqual([[1, "preparing"], [5, "preparing"]]);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("2 Orders packed."));
    expect(vi.mocked(startPreparing).mock.calls.map(([id]) => id)).toEqual([1, 5]);
    expect(refresh).toHaveBeenCalled();
  });

  it("rolls back and says which Orders the server refused and why", async () => {
    vi.mocked(deliverOrder).mockImplementation(async (id) => id === 3
      ? { ok: false, reason: "Only a dispatched Order can be delivered; it may have already changed. Refresh it before trying again." }
      : { ok: true, order: { id, status: "delivered", deliveryFeeInCentavos: null } });
    render(<Harness orders={[outForDelivery(3), outForDelivery(4)]} onMove={vi.fn()} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark 2 Orders delivered" }));
    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Mark 2 Orders delivered" }).at(-1)!); });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      "1 of 2 marked delivered. Not moved: #3: Only a dispatched Order can be delivered; it may have already changed. Refresh it before trying again.",
    ));
    expect(vi.mocked(deliverOrder).mock.calls).toEqual([[3], [4]]);
    expect(refresh).toHaveBeenCalled();
  });
});
