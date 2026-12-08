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
  expect(ledger).toEqual({ ok: true, ledger: {
    transactions: [{ id: "txn_1", type: "PAYMENT", status: "SUCCESSFUL", amountInCentavos: 35500, channelCode: "PH_GCASH", channelCategory: "EWALLET", referenceId: "order-5074", createdAt: new Date("2026-11-30T08:17:55Z") }],
    truncated: false, balanceInCentavos: 100000000, testMode: true, paymentsUnlisted: false,
  } });
});

it("passes on that Xendit could not list its payment lines, so the sync can say so", async () => {
  configure(() => Response.json({ transactions: [], truncated: false, balanceInCentavos: 0, testMode: true, paymentsUnlisted: true, unlistedTypes: ["PAYMENT"] }));
  expect(await readXenditLedger()).toMatchObject({ ok: true, ledger: { paymentsUnlisted: true } });
});

it("says it could not reach Xendit when the storefront refuses, answers badly, cannot be reached, or is not configured", async () => {
  const unreachable = { ok: false, failure: "unreachable" };
  configure(() => new Response("no", { status: 502 }));
  expect(await readXenditLedger()).toEqual(unreachable);
  configure(() => Response.json({ error: "Unauthorized" }, { status: 401 }));
  expect(await readXenditLedger()).toEqual(unreachable);
  configure(() => Response.json({ transactions: [] }));
  expect(await readXenditLedger()).toEqual(unreachable);
  configure(() => { throw new Error("offline"); });
  expect(await readXenditLedger()).toEqual(unreachable);
  vi.unstubAllEnvs();
  expect(await readXenditLedger()).toEqual(unreachable);
});

it("reads Xendit's own status from the storefront's 502 to tell a rate limit, a refused key and a Xendit fault apart", async () => {
  const answer = (xenditStatus: number, xenditCode?: string) => () =>
    Response.json({ error: "Xendit could not be reached.", xenditStatus, ...(xenditCode ? { xenditCode } : {}) }, { status: 502 });
  configure(answer(429, "RATE_LIMIT_EXCEEDED"));
  expect(await readXenditLedger()).toEqual({ ok: false, failure: "rate-limited" });
  configure(answer(401, "INVALID_API_KEY"));
  expect(await readXenditLedger()).toEqual({ ok: false, failure: "key-refused" });
  configure(answer(403));
  expect(await readXenditLedger()).toEqual({ ok: false, failure: "key-refused" });
  configure(answer(500));
  expect(await readXenditLedger()).toEqual({ ok: false, failure: "xendit-error" });
});

it("keeps Xendit's balance when the storefront says only the transaction list failed", async () => {
  configure(() => Response.json({ error: "Xendit could not be reached.", xenditStatus: 500, xenditCode: "SERVER_ERROR", balanceInCentavos: 100311606, testMode: true }, { status: 502 }));
  expect(await readXenditLedger()).toEqual({ ok: false, failure: "xendit-error", balance: { balanceInCentavos: 100311606, testMode: true } });
  configure(() => Response.json({ error: "Xendit could not be reached.", xenditStatus: 500, balanceInCentavos: 1.5 }, { status: 502 }));
  expect(await readXenditLedger()).toEqual({ ok: false, failure: "xendit-error" });
});
