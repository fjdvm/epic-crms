// @vitest-environment jsdom
import { Suspense } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PeriodNavigation, PeriodPicker } from "@/features/dashboard/period-navigation";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
// Records each link's prefetch: `true` renders the whole page ahead, the default ("auto") only its loading skeleton.
vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean | null }) => (
    <a href={href} data-prefetch={prefetch === true ? "true" : "auto"} {...rest}>{children}</a>
  ),
}));

afterEach(() => {
  cleanup();
  push.mockReset();
});

function Page() {
  return (
    <PeriodNavigation preset="7-days">
      <PeriodPicker />
      <Suspense fallback={<div role="status" aria-label="Loading Sales" />}>
        <p>₱1,000</p>
      </Suspense>
    </PeriodNavigation>
  );
}

describe("the Dashboard period picker", () => {
  it("highlights the clicked period at once without replacing rendered figures with skeletons", async () => {
    // The navigation never settles, as with a slow server.
    push.mockImplementation(() => new Promise(() => {}));
    render(<Page />);

    expect(screen.getByRole("link", { name: "7 days" }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("₱1,000")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("link", { name: "Last month" }));
    });

    expect(push).toHaveBeenCalledWith("/dashboard?period=last-month");
    expect(screen.getByRole("link", { name: "Last month" }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("link", { name: "7 days" }).getAttribute("aria-current")).toBeNull();
    expect(screen.queryByRole("status", { name: "Loading Sales" })).toBeNull();
    expect(screen.getByText("₱1,000")).toBeTruthy();
  });

  it("prefetches each period in full on the Dashboard, and only its skeleton where the page reads Xendit", () => {
    render(<PeriodNavigation preset="today"><PeriodPicker exportable={false} presets={["today"]} labels={{ today: "Today" }} /></PeriodNavigation>);
    expect(screen.getByRole("link", { name: "Today" }).getAttribute("data-prefetch")).toBe("true");
    cleanup();
    render(<PeriodNavigation preset="today" basePath="/transactions"><PeriodPicker exportable={false} prefetch={false} presets={["today"]} labels={{ today: "Today" }} /></PeriodNavigation>);
    const chip = screen.getByRole("link", { name: "Today" });
    expect(chip.getAttribute("href")).toBe("/transactions?period=today");
    expect(chip.getAttribute("data-prefetch")).toBe("auto");
  });
});
