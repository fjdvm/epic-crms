// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PeriodFiguresProvider, PeriodStatTile } from "@/features/dashboard/period-figures";
import { STALE_AFTER_MS } from "@/features/dashboard/period-store";
import { PeriodPicker } from "@/features/dashboard/period-navigation";
import { DASHBOARD_PRESETS, type PeriodPreset } from "@/features/dashboard/period";

const OTHERS = DASHBOARD_PRESETS.length - 1;

const nav = vi.hoisted(() => ({ push: vi.fn(), period: null as string | null }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push }),
  useSearchParams: () => new URLSearchParams(nav.period ? `period=${nav.period}` : ""),
}));

const sales = (current: number) => ({ ok: true as const, current, previous: 0 });
const settled = <T,>(value: T) => Promise.resolve(value);

let responses: Record<string, () => Promise<Response>>;
const fetchMock = vi.fn((url: string) => {
  const period = new URL(url, "http://localhost").searchParams.get("period")!;
  return (responses[period] ?? (() => new Promise<Response>(() => {})))();
});
const json = (body: unknown) => () => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

beforeEach(() => {
  nav.period = null;
  responses = {};
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  window.history.replaceState(null, "", "/dashboard");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function Page({ preset = "7-days", initial = settled(sales(100_000)) }: {
  preset?: PeriodPreset; initial?: Promise<ReturnType<typeof sales>>;
}) {
  return (
    <PeriodFiguresProvider preset={preset} initialWidgets={{ sales: initial }}>
      <PeriodPicker presets={DASHBOARD_PRESETS} />
      <PeriodStatTile name="sales" />
    </PeriodFiguresProvider>
  );
}

const mount = async (ui: React.ReactElement) => {
  let result!: ReturnType<typeof render>;
  await act(async () => { result = render(ui); });
  return result;
};
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const current = () => screen.getAllByRole("link").find((link) => link.getAttribute("aria-current") === "true")?.textContent;

describe("switching the Dashboard period on the client", () => {
  it("prefetches each other period once, then changes the figures at once with no page navigation", async () => {
    responses["last-month"] = json({ sales: sales(500_000) });
    await mount(<Page />);
    await flush();
    expect(screen.getByText("₱1,000.00")).toBeTruthy();
    // One request per other preset, and no more.
    expect(fetchMock).toHaveBeenCalledTimes(OTHERS);
    expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain("/api/dashboard/figures?period=7-days");

    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "Last month" })); });

    expect(current()).toBe("Last month");
    expect(screen.getByText("₱5,000.00")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(nav.push).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?period=last-month");
    expect(fetchMock).toHaveBeenCalledTimes(OTHERS);
  });

  it("shows only the widget's skeleton while a period is still loading", async () => {
    await mount(<Page />);
    await flush();

    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "90 days" })); });

    expect(current()).toBe("90 days");
    // React keeps the earlier figure in the DOM but hidden behind the skeleton.
    expect((screen.getByText("₱1,000.00").closest("section") as HTMLElement).style.display).toBe("none");
    expect(screen.getByRole("status", { name: "Loading Sales" })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Period" })).toBeTruthy();
  });

  it("shows Couldn't load when a period fails, and fetches it again on the next click", async () => {
    responses.today = () => Promise.resolve(new Response("nope", { status: 500 }));
    await mount(<Page />);
    await flush();

    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "Today" })); });
    await flush();
    expect(screen.getByText("Couldn't load")).toBeTruthy();

    responses.today = json({ sales: sales(300_000) });
    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "7 days" })); });
    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "Today" })); });
    await flush();
    expect(screen.getByText("₱3,000.00")).toBeTruthy();
    // The prefetch, the first click and the retry click.
    expect(fetchMock.mock.calls.filter(([url]) => url.endsWith("period=today"))).toHaveLength(3);
  });

  it("keeps stale figures on screen and refreshes them behind, only when clicked", async () => {
    const start = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(start);
    responses["this-month"] = json({ sales: sales(200_000) });
    await mount(<Page />);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(OTHERS);

    vi.spyOn(Date, "now").mockReturnValue(start + STALE_AFTER_MS + 1);
    let arrive!: () => void;
    responses["this-month"] = () => new Promise((resolve) => {
      arrive = () => resolve(new Response(JSON.stringify({ sales: sales(400_000) }), { status: 200 }));
    });
    // Time passing alone fetches nothing.
    expect(fetchMock).toHaveBeenCalledTimes(OTHERS);

    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "This month" })); });
    expect(screen.getByText("₱2,000.00")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    await act(async () => { arrive(); });
    await flush();
    expect(screen.getByText("₱4,000.00")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(OTHERS + 1);
  });

  it("follows Back to the earlier period without a fetch", async () => {
    responses["last-month"] = json({ sales: sales(500_000) });
    const { rerender } = await mount(<Page />);
    await flush();
    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "Last month" })); });
    nav.period = "last-month";
    await act(async () => { rerender(<Page />); });

    nav.period = null;
    await act(async () => { rerender(<Page />); });

    expect(current()).toBe("7 days");
    expect(screen.getByText("₱1,000.00")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(OTHERS);
  });

  it("does not fetch again on focus or visibility changes", async () => {
    await mount(<Page />);
    await flush();
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(OTHERS);
  });
});
