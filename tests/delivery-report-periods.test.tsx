// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PERIOD_PRESETS } from "@/features/dashboard/period";
import { PeriodPicker } from "@/features/dashboard/period-navigation";
import { DeliveryReportFigures, DeliveryReportPeriods } from "@/features/reports/delivery-report-periods";
import type { FulfilmentReport } from "@/features/reports/fulfilment-report";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));

const report = (placed: number): FulfilmentReport => ({
  ok: true,
  figures: { placedToDispatched: 3600, dispatchedToDelivered: null, cancellationRate: null, returnRate: null, placed, delivered: 0 },
});

let responses: Record<string, () => Promise<Response>>;
const fetchMock = vi.fn((url: string) => {
  const period = new URL(url, "http://localhost").searchParams.get("period")!;
  return (responses[period] ?? (() => new Promise<Response>(() => {})))();
});

beforeEach(() => {
  responses = {};
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  window.history.replaceState(null, "", "/delivery/reports");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Like a promise from a Server Component: a thenable whose `then` returns nothing, not a chained promise. */
function serverThenable<T>(value: T): Promise<T> {
  return { then(resolve: (value: T) => void) { resolve(value); } } as unknown as Promise<T>;
}

async function mount() {
  await act(async () => {
    render(
      <DeliveryReportPeriods preset="7-days" report={serverThenable(report(10))}>
        <PeriodPicker />
        <DeliveryReportFigures />
      </DeliveryReportPeriods>,
    );
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

const current = () => screen.getAllByRole("link").find((link) => link.getAttribute("aria-current") === "true")?.textContent;

describe("Delivery reports period switch", () => {
  it("prefetches each other period once, then switches the figures at once without a page navigation", async () => {
    responses["90-days"] = () => Promise.resolve(Response.json(report(250)));
    await mount();
    expect(fetchMock).toHaveBeenCalledTimes(PERIOD_PRESETS.length - 1);

    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "90 days" })); });

    expect(current()).toBe("90 days");
    expect(screen.getByText("Of 250 Orders placed")).toBeTruthy();
    expect(nav.push).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?period=90-days");
    expect(fetchMock).toHaveBeenCalledTimes(PERIOD_PRESETS.length - 1);
  });

  it("shows the unavailable notice for a failed period, and reads it again on the next click", async () => {
    responses.today = () => Promise.resolve(new Response("nope", { status: 500 }));
    await mount();

    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "Today" })); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(screen.getByText("Delivery reports are temporarily unavailable")).toBeTruthy();

    responses.today = () => Promise.resolve(Response.json(report(3)));
    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "7 days" })); });
    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "Today" })); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(screen.getByText("Of 3 Orders placed")).toBeTruthy();
  });
});
