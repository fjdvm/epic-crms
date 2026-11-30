import { afterEach, expect, it, vi } from "vitest";

import { readXenditTransaction } from "@/lib/storefront";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function configure(fetcher: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  vi.stubEnv("CREOMS_STOREFRONT_URL", "https://storefront.test");
  vi.stubEnv("CREOMS_SERVICE_SECRET", "s".repeat(40));
  vi.stubGlobal("fetch", vi.fn(async (url: URL, init: RequestInit) => fetcher(new URL(url), init)));
}

const transaction = {
  id: "txn_1", type: "PAYMENT", status: "SUCCESS", amountInCentavos: 35500, currency: "PHP", channelCode: "GCASH", channelCategory: "EWALLET",
  referenceId: "order-5074", createdAt: "2026-11-30T08:17:55.000Z", productId: "ewc_907f", accountIdentifier: null, netAmountInCentavos: 34435,
  settlementStatus: "PENDING", estimatedSettlementAt: "2026-12-02T08:17:00.000Z", updatedAt: "2026-11-30T08:18:01.000Z",
  fee: { xenditFeeInCentavos: 950, vatInCentavos: 115, withholdingTaxInCentavos: 0, thirdPartyWithholdingTaxInCentavos: 0, status: "COMPLETED" },
  paymentRequestId: "pr-386d", captureId: "cptr-06a8", paymentLinkId: "6b0d312d", reusablePaymentLinkId: null,
};

it("reads one transaction through the storefront with the read-only Xendit credential", async () => {
  let claims: Record<string, unknown> = {};
  let asked = new URL("https://x.test");
  configure((url, init) => {
    asked = url;
    const token = String((init.headers as Record<string, string>).Authorization).replace("Bearer ", "");
    claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    return Response.json({ transaction, payment: { paymentId: "py-1", status: "SUCCEEDED", description: "Order #5074", receiptId: "4ce991fc", issuerName: "GCASH", payerAccountLast4: "0917 123 4567" }, testMode: true });
  });
  const read = await readXenditTransaction("txn_1");
  expect(claims).toMatchObject({ aud: "brenraphaels-xendit", scope: "xendit:read" });
  expect(asked.pathname).toBe("/api/internal/xendit/transactions/txn_1");
  expect(read).toMatchObject({
    ok: true, testMode: true,
    transaction: { id: "txn_1", amountInCentavos: 35500, netAmountInCentavos: 34435, createdAt: new Date("2026-11-30T08:17:55Z"), estimatedSettlementAt: new Date("2026-12-02T08:17:00Z"),
      fee: { xenditFeeInCentavos: 950, vatInCentavos: 115 }, paymentRequestId: "pr-386d", captureId: "cptr-06a8", paymentLinkId: "6b0d312d" },
    // Never more than the last four digits of the payer's account, whatever arrives.
    payment: { receiptId: "4ce991fc", payerAccountLast4: "4567" },
  });
});

it("tells a missing transaction from a storefront or Xendit that cannot answer", async () => {
  configure(() => Response.json({ error: "Xendit has no such transaction." }, { status: 404 }));
  expect(await readXenditTransaction("txn_x")).toEqual({ ok: false, reason: "not-found" });
  configure(() => Response.json({ error: "Xendit could not be reached." }, { status: 502 }));
  expect(await readXenditTransaction("txn_1")).toEqual({ ok: false, reason: "unreachable" });
  configure(() => Response.json({ transaction: { ...transaction, id: "txn_other" } }));
  expect(await readXenditTransaction("txn_1")).toEqual({ ok: false, reason: "unreachable" });
  configure(() => { throw new Error("offline"); });
  expect(await readXenditTransaction("txn_1")).toEqual({ ok: false, reason: "unreachable" });
  vi.unstubAllEnvs();
  expect(await readXenditTransaction("txn_1")).toEqual({ ok: false, reason: "unreachable" });
});
