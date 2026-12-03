import { describe, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { cancelReasonPrompt, cleanReason, draftReason, DRAFT_UNAVAILABLE, type CancelReasonFacts } from "@/features/orders/cancel-reason-draft";

function model(text: string) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text }],
      finishReason: { unified: "stop", raw: undefined },
      usage: { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } },
      warnings: [],
    }),
  });
}
const facts: CancelReasonFacts = { status: "placed", paymentMethod: "cash-on-delivery", paid: false, fulfilment: "delivery", seniorPwdPending: false, deliveryFeeQuoted: false };
const reply = (reason: string) => [{ name: "groq", model: model(JSON.stringify({ reason })) }];

describe("the ✨ cancel reason", () => {
  it("returns the model's reason as plain one-line text", async () => {
    expect(await draftReason("cancel", facts, "", reply("We're sorry, we can't deliver\nto your area <yet>."))).toEqual({ ok: true, reason: "We're sorry, we can't deliver to your area yet." });
  });

  it("refuses a draft that promises timing, money or links", async () => {
    for (const text of ["Your refund will be refunded within 3 days.", "Use this voucher next time.", "See https://shop.example for details.", "We will refund ₱355."]) {
      const result = await draftReason("cancel-paid", { ...facts, paid: true, paymentMethod: "gcash" }, "", reply(text));
      expect(result.ok, text).toBe(false);
    }
  });

  it("says AI is unavailable when no model answers, and the field still works by hand", async () => {
    expect(await draftReason("reject", facts, "", [])).toEqual({ ok: false, reason: DRAFT_UNAVAILABLE });
  });

  it("sends the model only the Order facts and a cleaned, bounded Staff note", async () => {
    const prompt = JSON.parse(cancelReasonPrompt("dispatched", facts, `<script>x</script> rider ${"a".repeat(400)}`));
    expect(Object.keys(prompt.order).sort()).toEqual(["deliveryFeeQuoted", "fulfilment", "paid", "paymentMethod", "seniorPwdIdWaitingForReview", "status"]);
    expect(prompt.staffNote).not.toMatch(/[<>]/);
    expect(prompt.staffNote.length).toBeLessThanOrEqual(300);
    expect(prompt.situation).toMatch(/courier/);
  });

  it("cleans markup and control characters and keeps 500 characters at most", () => {
    expect(cleanReason(" a<b>\u0007c ")).toBe("ab c");
    expect(cleanReason("x".repeat(600))).toHaveLength(500);
  });
});
