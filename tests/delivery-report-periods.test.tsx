// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
      <DeliveryReportPeriods preset="2026-01-01~2026-01-07" report={serverThenable(report(10))}>
        <PeriodPicker />
        <DeliveryReportFigures />
      </DeliveryReportPeriods>,
    );
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

const JAN = "2026-01-01~2026-01-07";
const FEB = "2026-02-01~2026-02-28";

/** Picks a later range: From first (briefly after To, so nothing loads), then To. */
async function pickLater(key: string) {
  const [from, to] = key.split("~");
  await act(async () => { fireEvent.change(screen.getByLabelText("From"), { target: { value: from } }); });
  await act(async () => { fireEvent.change(screen.getByLabelText("To"), { target: { value: to } }); });
}
async function pickEarlier(key: string) {
  const [from, to] = key.split("~");
  await act(async () => { fireEvent.change(screen.getByLabelText("To"), { target: { value: to } }); });
  await act(async () => { fireEvent.change(screen.getByLabelText("From"), { target: { value: from } }); });
}

describe("Delivery reports period switch", () => {
  it("switches the figures at once for a picked range, without a page navigation", async () => {
    responses[FEB] = () => Promise.resolve(Response.json(report(250)));
    await mount();
    expect(fetchMock).not.toHaveBeenCalled();

    await pickLater(FEB);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    expect(screen.getByText("Of 250 Orders placed")).toBeTruthy();
    expect(nav.push).not.toHaveBeenCalled();
    expect(new URLSearchParams(window.location.search).get("period")).toBe(FEB);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shows the unavailable notice for a failed period, and reads it again when picked again", async () => {
    responses[FEB] = () => Promise.resolve(new Response("nope", { status: 500 }));
    await mount();

    await pickLater(FEB);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(screen.getByText("Delivery reports are temporarily unavailable")).toBeTruthy();

    responses[FEB] = () => Promise.resolve(Response.json(report(3)));
    await pickEarlier(JAN);
    await pickLater(FEB);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(screen.getByText("Of 3 Orders placed")).toBeTruthy();
  });
});
