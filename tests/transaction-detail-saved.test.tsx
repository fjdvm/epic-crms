// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import TransactionPage from "@/app/(app)/transactions/[id]/page";

const mocks = vi.hoisted(() => ({ read: vi.fn(), saved: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn() }), notFound: () => { throw new Error("not found"); } }));
vi.mock("@/lib/portal/staff", () => ({ requireModule: vi.fn(async () => ({ id: "u1", name: "Ana", role: "Staff" })) }));
vi.mock("@/lib/storefront", () => ({ readXenditTransaction: mocks.read }));
vi.mock("@/features/orders/xendit-log", () => ({ loadSavedLine: mocks.saved }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: () => ({}) }));
vi.mock("@/lib/db", () => ({ database: () => ({}) }));
vi.mock("@/features/orders/transaction-detail", () => ({ transactionOrder: vi.fn(async () => null) }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const open = async (id: string) => render(await TransactionPage({ params: Promise.resolve({ id }) } as never));

it("shows the shop's saved copy of a line when Xendit cannot be reached", async () => {
  mocks.read.mockResolvedValue({ ok: false, reason: "unreachable" });
  mocks.saved.mockResolvedValue({
    id: "txn_3", type: "TOPUP", status: "SUCCESSFUL", amountInCentavos: 100_000_000, channelCode: null, channelCategory: null,
    referenceId: "topupactivity-f47", createdAt: new Date("2026-11-29T14:16:09Z"),
  });
  await open("txn_3");
  expect(screen.getByText("Showing the shop's saved copy")).toBeTruthy();
  expect(screen.getAllByText(/1,000,000\.00/).length).toBeGreaterThan(0);
  expect(mocks.saved).toHaveBeenCalledWith({}, "txn_3");
});

it("says Xendit could not be reached when the shop has no saved copy either", async () => {
  mocks.read.mockResolvedValue({ ok: false, reason: "unreachable" });
  mocks.saved.mockResolvedValue(null);
  await open("txn_9");
  expect(screen.getByText("Xendit could not be reached")).toBeTruthy();
});
