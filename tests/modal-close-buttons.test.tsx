// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetTitle } from "@/components/ui/sheet";
import { OrderActionDialog } from "@/features/orders/action-dialog";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

afterEach(cleanup);

// Owner's rule: no corner X on any modal or drawer; it closes through a Cancel or Close button (or Esc).
// One exception (2026-12-04): the Copilot drawer closes from an X in its top-left corner (tests/ai-advisor-drawer.test.tsx).
describe("modals and drawers have no corner X", () => {
  it("a dialog draws no close button of its own", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
          <DialogDescription>Body</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    expect(screen.getByRole("dialog").className).toContain("overflow-y-auto");
  });

  it("a sheet draws no close button of its own, and its body scrolls", () => {
    render(
      <Sheet open>
        <SheetContent>
          <SheetTitle>Title</SheetTitle>
          <SheetDescription>Body</SheetDescription>
          <SheetBody data-testid="body">Long content</SheetBody>
        </SheetContent>
      </Sheet>,
    );
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    expect(screen.getByTestId("body").className).toContain("overflow-y-auto");
  });

  it("a sheet's footer Close button closes it", async () => {
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange}>
        <SheetContent>
          <SheetTitle>Title</SheetTitle>
          <SheetDescription>Body</SheetDescription>
          <SheetFooter><SheetClose>Close</SheetClose></SheetFooter>
        </SheetContent>
      </Sheet>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("the action confirm dialog has only Cancel, and its body scrolls", async () => {
    render(
      <OrderActionDialog trigger="Do it" title="Do it?" description="Check first." confirm="Yes" busy="Working…"
        successMessage="Done." run={async () => ({ ok: true })}>
        <p data-testid="details">Details</p>
      </OrderActionDialog>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    expect(screen.getByTestId("details").parentElement!.className).toContain("overflow-y-auto");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });
});
