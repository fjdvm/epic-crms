// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { switchAutoReply } from "@/features/tickets/actions";
import { AutoReplyToggle } from "@/features/tickets/auto-reply-toggle";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/features/tickets/actions", () => ({ switchAutoReply: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const button = () => screen.getByRole("button", { name: /Auto/ });

describe("the Auto switch on a Conversation", () => {
  it("turns on at once and stays on when the server agrees", async () => {
    let finish!: (v: { ok: true }) => void;
    vi.mocked(switchAutoReply).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(<AutoReplyToggle ticketId={7} initial={{ enabled: false, changedByName: null }} />);
    expect(button().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button());
    // Shown before the server answers.
    expect(button().getAttribute("aria-pressed")).toBe("true");
    expect(switchAutoReply).toHaveBeenCalledWith(7, true);
    finish({ ok: true });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("rolls back and says why when the server refuses", async () => {
    vi.mocked(switchAutoReply).mockResolvedValue({ ok: false, reason: "read-only" });
    render(<AutoReplyToggle ticketId={7} initial={{ enabled: true, changedByName: "Ana" }} />);
    fireEvent.click(button());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Your Role can only view shop work, so Auto reply stays as it was."));
    expect(button().getAttribute("aria-pressed")).toBe("true");
  });

  it("rolls back when the server never answers", async () => {
    vi.mocked(switchAutoReply).mockRejectedValue(new Error("offline"));
    render(<AutoReplyToggle ticketId={7} initial={{ enabled: false, changedByName: null }} />);
    fireEvent.click(button());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(button().getAttribute("aria-pressed")).toBe("false");
  });
});
