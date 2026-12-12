// @vitest-environment jsdom
import { Suspense } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PeriodChoices, PeriodNavigation, PeriodPicker } from "@/features/dashboard/period-navigation";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

afterEach(() => {
  cleanup();
  push.mockReset();
});

function Page() {
  return (
    <PeriodNavigation preset="2026-01-01~2026-01-07">
      <PeriodPicker />
      <Suspense fallback={<div role="status" aria-label="Loading Sales" />}>
        <p>₱1,000</p>
      </Suspense>
    </PeriodNavigation>
  );
}

describe("the period date range", () => {
  it("shows From and To, and opens a valid range at once without replacing rendered figures with skeletons", async () => {
    // The navigation never settles, as with a slow server.
    push.mockImplementation(() => new Promise(() => {}));
    render(<Page />);

    expect((screen.getByLabelText("From") as HTMLInputElement).value).toBe("2026-01-01");
    expect((screen.getByLabelText("To") as HTMLInputElement).value).toBe("2026-01-07");
    expect(screen.queryByRole("link")).toBeNull();

    await act(async () => {
      fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-01-03" } });
    });

    expect(push).toHaveBeenCalledWith("/dashboard?period=2026-01-03~2026-01-07");
    expect((screen.getByLabelText("From") as HTMLInputElement).value).toBe("2026-01-03");
    expect(screen.queryByRole("status", { name: "Loading Sales" })).toBeNull();
    expect(screen.getByText("₱1,000")).toBeTruthy();
  });

  it("refuses a To after today or From after To, saying why, and loads nothing", async () => {
    render(<Page />);
    await act(async () => { fireEvent.change(screen.getByLabelText("To"), { target: { value: "2099-01-01" } }); });
    expect(screen.getByRole("alert").textContent).toBe("To cannot be after today.");
    await act(async () => { fireEvent.change(screen.getByLabelText("To"), { target: { value: "2025-12-01" } }); });
    expect(screen.getByRole("alert").textContent).toBe("From must be on or before To.");
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps two fixed choices for AI insights' stored runs", () => {
    render(
      <PeriodNavigation preset="7-days" basePath="/dashboard/ai-insights">
        <PeriodChoices presets={["7-days", "30-days"]} labels={{ "7-days": "Last 7 days", "30-days": "Last 30 days" }} />
      </PeriodNavigation>,
    );
    expect(screen.getByRole("link", { name: "Last 7 days" }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("link", { name: "Last 30 days" }).getAttribute("href")).toBe("/dashboard/ai-insights?period=30-days");
  });
});
