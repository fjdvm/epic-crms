// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CartLimitForm } from "@/features/management/cart-limit-form";
import { changeCartLimitAction } from "@/features/management/settings-actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/management/settings-actions", () => ({ changeCartLimitAction: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const type = (v: string) => fireEvent.change(screen.getByLabelText("Most of one item"), { target: { value: v } });
const open = () => fireEvent.click(screen.getByRole("button", { name: "Save cart limit" }));
const confirm = () => fireEvent.click(screen.getAllByRole("button", { name: "Save cart limit" }).at(-1)!);

describe("CartLimitForm", () => {
  it("shows a plain-word error for an invalid limit and cannot be confirmed", () => {
    render(<CartLimitForm currentLimit={10} />);
    type("100");
    expect(screen.getByRole("alert").textContent).toMatch(/1 to 99/);
    open();
    expect(screen.getAllByRole("button", { name: "Save cart limit" }).at(-1)).toHaveProperty("disabled", true);
    expect(changeCartLimitAction).not.toHaveBeenCalled();
  });

  it("cannot be saved unchanged, nor when the current limit could not be loaded", () => {
    render(<CartLimitForm currentLimit={10} />);
    open();
    expect(screen.getAllByRole("button", { name: "Save cart limit" }).at(-1)).toHaveProperty("disabled", true);
    cleanup();
    render(<CartLimitForm currentLimit={null} />);
    expect(screen.getByRole("status").textContent).toMatch(/could not be loaded/);
    expect(screen.getByLabelText("Most of one item")).toHaveProperty("disabled", true);
  });

  it("confirms first, spins while saving and is not optimistic", async () => {
    let finish!: (v: { ok: true }) => void;
    vi.mocked(changeCartLimitAction).mockReturnValue(new Promise((r) => { finish = r; }));
    render(<CartLimitForm currentLimit={10} />);
    type("5");
    open();
    expect(changeCartLimitAction).not.toHaveBeenCalled();
    expect(screen.getByText(/nothing is removed from it/)).toBeTruthy();
    confirm();
    expect(screen.getByRole("button", { name: "Saving…" }).getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("Current: 10 of each item")).toBeTruthy();
    finish({ ok: true });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Cart limit saved."));
    expect(changeCartLimitAction).toHaveBeenCalledWith("5");
  });

  it("says why when the server refuses and keeps the shown value", async () => {
    vi.mocked(changeCartLimitAction).mockResolvedValue({ ok: false, reason: "Only a Manager can change the cart limit." });
    render(<CartLimitForm currentLimit={10} />);
    type("5");
    open();
    confirm();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Only a Manager can change the cart limit."));
    expect(screen.getByText("Current: 10 of each item")).toBeTruthy();
  });
});
