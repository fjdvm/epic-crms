// @vitest-environment jsdom
/* eslint-disable react-hooks/refs, react-hooks/immutability -- the probe captures the guard's handlers to call them as an outside click would. */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useDiscardGuard } from "@/components/ui/discard-guard";

afterEach(cleanup);

function FormDialog({ withCancel = true }: { withCancel?: boolean }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <p>{open ? "open" : "closed"}</p>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Decline request</DialogTitle>
          <textarea aria-label="Reason" defaultValue="" />
          {withCancel && <button type="button" onClick={() => setOpen(false)}>Cancel</button>}
        </DialogContent>
      </Dialog>
    </>
  );
}

const type = (label: string) => fireEvent.input(screen.getByLabelText(label), { target: { value: "half a thought" } });
describe("leaving a dialog or drawer", () => {
  it("closes on Cancel at once when nothing was typed", () => {
    render(<FormDialog />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("closed")).toBeTruthy();
  });

  it("asks before Cancel throws away what was typed: Keep editing stays, Discard leaves", async () => {
    render(<FormDialog />);
    type("Reason");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("alertdialog", { name: "Discard what you typed?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog", { name: "Discard what you typed?" })).toBeNull());
    expect(screen.getByText("open")).toBeTruthy();
    expect((screen.getByLabelText("Reason") as HTMLTextAreaElement).value).toBe("half a thought");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.getByText("closed")).toBeTruthy());
  });

  it("asks on Esc too once something is typed", async () => {
    render(<FormDialog />);
    type("Reason");
    fireEvent.keyDown(screen.getByLabelText("Reason"), { key: "Escape" });
    expect(screen.getByRole("alertdialog", { name: "Discard what you typed?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.getByText("closed")).toBeTruthy());
  });

  // jsdom does not deliver Radix's outside pointer events, so the rule is checked on the guard's own handler.
  it("on a click outside: a drawer closes, a dialog with Cancel stays, and typed text asks first", () => {
    const seen: Record<string, ReturnType<typeof useDiscardGuard>["handlers"]> = {};
    function Probe({ name, cancel }: { name: string; cancel: boolean }) {
      const guard = useDiscardGuard<HTMLDivElement>({});
      seen[name] = guard.handlers;
      return (
        <div ref={guard.setNode} onInput={guard.handlers.onInputCapture}>
          <textarea aria-label={name} defaultValue="" />
          {cancel && <button type="button">Cancel</button>}
          {guard.confirm}
        </div>
      );
    }
    render(<><Probe name="drawer" cancel={false} /><Probe name="form" cancel /></>);
    const click = () => {
      const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
      return event;
    };
    const press = (name: string) => {
      const event = click();
      act(() => seen[name].onPointerDownOutside!(event as never));
      return event.defaultPrevented;
    };

    expect(press("drawer")).toBe(false);
    expect(press("form")).toBe(true);
    fireEvent.input(screen.getByLabelText("drawer"), { target: { value: "half a thought" } });
    expect(press("drawer")).toBe(true);
    expect(screen.getByRole("alertdialog", { name: "Discard what you typed?" })).toBeTruthy();
  });
});
