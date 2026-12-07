import { beforeEach, expect, it, vi } from "vitest";

const { requireModule, validateSession, changeStorefront, denied } = vi.hoisted(() => ({
  requireModule: vi.fn(), validateSession: vi.fn(), changeStorefront: vi.fn(), denied: vi.fn(),
}));
vi.mock("@/lib/portal/staff", () => ({ requireModule }));
vi.mock("@/lib/portal/client", () => ({ validateSession }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: vi.fn() }));
vi.mock("@/lib/db", () => ({ database: vi.fn() }));
vi.mock("@/lib/tickets-db", () => ({ ticketsDatabase: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/orders/fulfilment-audit", () => ({ auditFulfilment: vi.fn(), auditFulfilmentDenied: denied }));
vi.mock("@/lib/storefront", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/storefront")>(), changeFailedDelivery: changeStorefront,
}));

import { POST as codAmount } from "@/app/api/cod/amount/route";
import { changeFailedDelivery } from "@/features/orders/failed-delivery-actions";

beforeEach(() => {
  vi.clearAllMocks();
  requireModule.mockResolvedValue({ id: "p1", username: "liza", name: "Liza Cruz", role: "Staff" });
  validateSession.mockResolvedValue({ decision: "allowed", staff: { id: "m1", name: "Mario", role: "CREOMS Manager" } });
});

const post = (body: string) => new Request("http://creoms/api/cod/amount", { method: "POST", body, headers: { authorization: "Bearer handle" } });

it("answers a malformed Cash on Delivery settings body with 400, not 503", async () => {
  for (const body of ["{nope", "null", "[1]", ""]) {
    const response = await codAmount(post(body));
    expect(response.status, body).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
});

it("keeps the Cash on Delivery amount refusal word for word", async () => {
  const response = await codAmount(post(JSON.stringify({ amountInCentavos: -1 })));
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ ok: false, reason: "Enter a nonnegative whole number of centavos." });
});

const attemptId = "0b8f4a6e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const record = (patch: Record<string, unknown>) => ({ action: "record", attemptId, reason: "No one answered", nextStep: "rebook", customerMessage: "We will try again.", ...patch });

it("refuses a failed delivery record with a reason that is not plain text, before the storefront", async () => {
  expect(await changeFailedDelivery(7, record({ reason: "<img src=x>" }) as never)).toEqual({ ok: false, reason: "Write the reason in plain text, without < or > or hidden characters." });
  expect(await changeFailedDelivery(7, record({ nextStep: "teleport" }) as never)).toEqual({ ok: false, reason: "Choose what happens next." });
  expect(await changeFailedDelivery(7, record({ customerMessage: "m".repeat(1001) }) as never)).toEqual({ ok: false, reason: "Keep the message to the Customer to 1,000 characters or fewer." });
  expect(changeStorefront).not.toHaveBeenCalled();
  expect(denied).toHaveBeenCalledTimes(3);
});
