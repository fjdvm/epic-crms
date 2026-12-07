import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { changeDispatchedCancellation } from "@/lib/storefront";

/** epic-crms#914: approving a dispatched cancellation tells CREOMS what Lalamove did with the booking. */
const decide = { action: "decide" as const, requestId: "11111111-1111-4111-8111-111111111111", decision: "approved" as const, reason: "Changed my mind" };
const answer = (extra: object) => vi.fn(async () => Response.json({ id: 7, requestId: decide.requestId, status: "approved", ...extra }));

beforeEach(() => {
  vi.stubEnv("CREOMS_STOREFRONT_URL", "https://shop.test");
  vi.stubEnv("CREOMS_SERVICE_SECRET", "x".repeat(40));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("passes on a refused booking cancel with Lalamove's reason", async () => {
  vi.stubGlobal("fetch", answer({ courierCancel: { outcome: "refused", reason: "The rider already picked up the goods.", bookingId: "LL1" } }));
  expect(await changeDispatchedCancellation(7, decide, { id: "m1", name: "Ana" })).toEqual({ ok: true, requestId: decide.requestId, status: "approved",
    courierCancel: { outcome: "refused", reason: "The rider already picked up the goods.", bookingId: "LL1" } });
});

it("ignores an unknown courier outcome and works without one", async () => {
  vi.stubGlobal("fetch", answer({ courierCancel: { outcome: "maybe" } }));
  expect(await changeDispatchedCancellation(7, decide, { id: "m1", name: "Ana" })).toEqual({ ok: true, requestId: decide.requestId, status: "approved" });
  vi.stubGlobal("fetch", answer({}));
  expect(await changeDispatchedCancellation(7, decide, { id: "m1", name: "Ana" })).toEqual({ ok: true, requestId: decide.requestId, status: "approved" });
});
