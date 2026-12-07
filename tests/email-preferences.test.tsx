// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import EmailNotificationsLoading from "@/app/(app)/settings/email-notifications/loading";
import { setEmailCategory } from "@/features/notifications/email-actions";
import { EMAIL_CATEGORY_OF } from "@/features/notifications/email-categories";
import { emailHolder, shownCategories } from "@/features/notifications/email-preferences";
import { EmailPreferencesForm } from "@/features/notifications/email-preferences-form";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/features/notifications/email-actions", () => ({ setEmailCategory: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const returns = () => screen.getByRole("switch", { name: "Email me about Returns" });

describe("the Email notifications page", () => {
  it("shows its skeleton at once", () => {
    render(<EmailNotificationsLoading />);
    expect(screen.getByRole("status", { name: "Loading Email notifications" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Email notifications" })).toBeTruthy();
    expect(screen.getAllByTestId("email-category-skeleton").length).toBeGreaterThan(0);
  });

  it("shows only the categories whose Module the person holds, on unless muted", () => {
    render(<EmailPreferencesForm shown={["tickets", "returns"]} muted={["tickets"]} />);
    expect(screen.getAllByRole("switch")).toHaveLength(2);
    expect(screen.getByRole("switch", { name: "Email me about Tickets" }).getAttribute("aria-checked")).toBe("false");
    expect(returns().getAttribute("aria-checked")).toBe("true");
  });

  it("turns a category off at once and keeps it when the server agrees", async () => {
    let finish!: (v: { ok: true }) => void;
    vi.mocked(setEmailCategory).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(<EmailPreferencesForm shown={["returns"]} muted={[]} />);
    fireEvent.click(returns());
    expect(returns().getAttribute("aria-checked")).toBe("false");
    expect(setEmailCategory).toHaveBeenCalledWith("returns", false);
    finish({ ok: true });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("rolls back and shows the refusal message when the server refuses", async () => {
    vi.mocked(setEmailCategory).mockResolvedValue({ ok: false, reason: "unavailable" });
    render(<EmailPreferencesForm shown={["returns"]} muted={[]} />);
    fireEvent.click(returns());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("CREOMS could not save your email setting just now. It is back as it was; try again."));
    expect(returns().getAttribute("aria-checked")).toBe("true");
  });

  it("rolls back when the server never answers", async () => {
    vi.mocked(setEmailCategory).mockRejectedValue(new Error("offline"));
    render(<EmailPreferencesForm shown={["returns"]} muted={["returns"]} />);
    fireEvent.click(returns());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(returns().getAttribute("aria-checked")).toBe("false");
  });
});

describe("email categories", () => {
  it("are shown by Module, and the Manager-only ones only to Manager-level Roles", () => {
    expect(shownCategories(emailHolder("Staff / Employee", ["/tickets", "/refund-requests", "/dashboard"]))).toEqual(["tickets", "returns", "unusual-activity"]);
    // Unusual activity follows the card's Module (#921): Dashboard alone gives none.
    expect(shownCategories(emailHolder("Staff / Employee", ["/tickets", "/dashboard"]))).toEqual(["tickets"]);
    expect(shownCategories(emailHolder("CEO", ["/orders", "/transactions", "/dashboard", "/approvals"])))
      .toEqual(["orders", "delivery", "approvals", "unusual-activity", "conflicts"]);
  });

  it("never email a New Order or a New Customer", () => {
    for (const kind of ["order-placed", "order-free-delivery", "order-delivery-fee", "new-customer"] as const) expect(EMAIL_CATEGORY_OF[kind]).toBeNull();
  });
});
