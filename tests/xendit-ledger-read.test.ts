import { afterEach, expect, it, vi } from "vitest";

import { readXenditLedger } from "@/lib/storefront";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function configure(fetcher: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  vi.stubEnv("CREOMS_STOREFRONT_URL", "https://storefront.test");
  vi.stubEnv("CREOMS_SERVICE_SECRET", "s".repeat(40));
  vi.stubGlobal("fetch", vi.fn(async (url: URL, init: RequestInit) => fetcher(new URL(url), init)));
}

const line = { id: "txn_1", type: "PAYMENT", status: "SUCCESSFUL", amountInCentavos: 35500, currency: "PHP", channelCode: "PH_GCASH", channelCategory: "EWALLET", referenceId: "order-5074", createdAt: "2026-11-30T08:17:55.000Z" };

it("reads the Xendit ledger through the storefront with a read-only Xendit credential and the period", async () => {
  let claims: Record<string, unknown> = {};
  let asked = new URL("https://x.test");
  configure((url, init) => {
    asked = url;
    const token = String((init.headers as Record<string, string>).Authorization).replace("Bearer ", "");
    claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    return Response.json({ transactions: [line, { ...line, id: "" }, { ...line, id: "txn_2", amountInCentavos: 1.5 }], truncated: false, balanceInCentavos: 100000000, testMode: true });
  });
  const ledger = await readXenditLedger({ from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-12-01T00:00:00Z") });
  expect(claims).toMatchObject({ aud: "brenraphaels-xendit", scope: "xendit:read" });
  expect(asked.pathname).toBe("/api/internal/xendit/transactions");
  expect(asked.searchParams.get("from")).toBe("2026-11-01T00:00:00.000Z");
  expect(ledger).toEqual({
    transactions: [{ id: "txn_1", type: "PAYMENT", status: "SUCCESSFUL", amountInCentavos: 35500, channelCode: "PH_GCASH", channelCategory: "EWALLET", referenceId: "order-5074", createdAt: new Date("2026-11-30T08:17:55Z") }],
    truncated: false, balanceInCentavos: 100000000, testMode: true,
  });
});

it("returns null when the storefront refuses, answers badly, cannot be reached, or is not configured", async () => {
  configure(() => new Response("no", { status: 502 }));
  expect(await readXenditLedger()).toBeNull();
  configure(() => Response.json({ transactions: [] }));
  expect(await readXenditLedger()).toBeNull();
  configure(() => { throw new Error("offline"); });
  expect(await readXenditLedger()).toBeNull();
  vi.unstubAllEnvs();
  expect(await readXenditLedger()).toBeNull();
});
