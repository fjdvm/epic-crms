// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PeriodFiguresProvider, PeriodStatTile } from "@/features/dashboard/period-figures";
import { STALE_AFTER_MS } from "@/features/dashboard/period-store";
import { PeriodPicker } from "@/features/dashboard/period-navigation";

const nav = vi.hoisted(() => ({ push: vi.fn(), period: null as string | null }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push }),
  useSearchParams: () => new URLSearchParams(nav.period ? `period=${nav.period}` : ""),
}));

// Disjoint past ranges, so a two-step pick never passes through another valid range.
const JAN = "2026-01-01~2026-01-07";
const FEB = "2026-02-01~2026-02-28";
const MAR = "2026-03-01~2026-03-31";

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

function Page({ preset = JAN, initial = settled(sales(100_000)) }: { preset?: string; initial?: Promise<ReturnType<typeof sales>> }) {
  return (
    <PeriodFiguresProvider preset={preset} initialWidgets={{ sales: initial }}>
      <PeriodPicker />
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
const fromInput = () => screen.getByLabelText("From") as HTMLInputElement;
const toInput = () => screen.getByLabelText("To") as HTMLInputElement;
const shown = () => `${fromInput().value}~${toInput().value}`;

/** Picks a range later than the shown one: From first (briefly after To, so nothing loads), then To. */
async function pickLater(key: string) {
  const [from, to] = key.split("~");
  await act(async () => { fireEvent.change(fromInput(), { target: { value: from } }); });
  await act(async () => { fireEvent.change(toInput(), { target: { value: to } }); });
}
/** Picks a range earlier than the shown one: To first, then From. */
async function pickEarlier(key: string) {
  const [from, to] = key.split("~");
  await act(async () => { fireEvent.change(toInput(), { target: { value: to } }); });
  await act(async () => { fireEvent.change(fromInput(), { target: { value: from } }); });
}

describe("switching the Dashboard period on the client", () => {
  it("shows the period's From and To dates, then changes the figures at once with no page navigation", async () => {
    responses[FEB] = json({ sales: sales(500_000) });
    await mount(<Page />);
    await flush();
    expect(shown()).toBe(JAN);
    expect(screen.getByText("₱1,000.00")).toBeTruthy();
    // Nothing is read ahead: any range can be picked.
    expect(fetchMock).not.toHaveBeenCalled();

    await pickLater(FEB);
    await flush();

    expect(shown()).toBe(FEB);
    expect(screen.getByText("₱5,000.00")).toBeTruthy();
    expect(nav.push).not.toHaveBeenCalled();
    expect(new URLSearchParams(window.location.search).get("period")).toBe(FEB);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("says why a range cannot be used and keeps the figures", async () => {
    await mount(<Page />);
    await act(async () => { fireEvent.change(fromInput(), { target: { value: "2026-02-01" } }); });
    expect(screen.getByRole("alert").textContent).toBe("From must be on or before To.");
    expect(screen.getByText("₱1,000.00")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows only the widget's skeleton while a period is still loading", async () => {
    await mount(<Page />);
    await flush();

    await pickLater(MAR);

    expect(shown()).toBe(MAR);
    // React keeps the earlier figure in the DOM but hidden behind the skeleton.
    expect((screen.getByText("₱1,000.00").closest("section") as HTMLElement).style.display).toBe("none");
    expect(screen.getByRole("status", { name: "Loading Sales" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Period" })).toBeTruthy();
  });

  it("shows Couldn't load when a period fails, and fetches it again when picked again", async () => {
    responses[FEB] = () => Promise.resolve(new Response("nope", { status: 500 }));
    await mount(<Page />);
    await flush();

    await pickLater(FEB);
    await flush();
    expect(screen.getByText("Couldn't load")).toBeTruthy();

    responses[FEB] = json({ sales: sales(300_000) });
    await pickEarlier(JAN);
    await pickLater(FEB);
    await flush();
    expect(screen.getByText("₱3,000.00")).toBeTruthy();
    expect(fetchMock.mock.calls.filter(([url]) => url.endsWith(`period=${FEB}`))).toHaveLength(2);
  });

  it("keeps stale figures on screen and refreshes them behind, only when picked", async () => {
    const start = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(start);
    responses[FEB] = json({ sales: sales(200_000) });
    await mount(<Page />);
    await pickLater(FEB);
    await flush();
    await pickEarlier(JAN);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.spyOn(Date, "now").mockReturnValue(start + STALE_AFTER_MS + 1);
    let arrive!: () => void;
    responses[FEB] = () => new Promise((resolve) => {
      arrive = () => resolve(new Response(JSON.stringify({ sales: sales(400_000) }), { status: 200 }));
    });
    // Time passing alone fetches nothing.
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await pickLater(FEB);
    expect(screen.getByText("₱2,000.00")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    await act(async () => { arrive(); });
    await flush();
    expect(screen.getByText("₱4,000.00")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("follows Back to the earlier period without a fetch", async () => {
    responses[FEB] = json({ sales: sales(500_000) });
    const { rerender } = await mount(<Page />);
    await flush();
    await pickLater(FEB);
    await flush();
    nav.period = FEB;
    await act(async () => { rerender(<Page />); });

    nav.period = null;
    await act(async () => { rerender(<Page />); });

    expect(shown()).toBe(JAN);
    expect(screen.getByText("₱1,000.00")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not fetch on focus or visibility changes", async () => {
    await mount(<Page />);
    await flush();
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
