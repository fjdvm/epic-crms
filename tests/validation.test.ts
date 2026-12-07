import { describe, expect, it } from "vitest";
import { z } from "zod";

import * as v from "@/lib/validation/fields";
import { cleanText, hasRefusedCharacter, isoDay, pesosToCentavos, phMobile } from "@/lib/validation/normalize";
import { formObject, parseInput } from "@/lib/validation/result";
import { readJson, readQuery, upstream } from "@/lib/validation/route";

describe("normalisers", () => {
  it("cleans text to NFC, trims it and makes line breaks plain", () => {
    expect(cleanText("  cafe\u0301\r\nok \u3000")).toBe("caf\u00e9\nok");
  });

  it("refuses angle brackets, control and invisible characters, but not emoji joiners", () => {
    expect(hasRefusedCharacter("<script>")).toBe(true);
    expect(hasRefusedCharacter("bad\u0000")).toBe(true);
    expect(hasRefusedCharacter("flip\u202e")).toBe(true);
    expect(hasRefusedCharacter("blank\u3164")).toBe(true);
    expect(hasRefusedCharacter("two\nlines")).toBe(true);
    expect(hasRefusedCharacter("two\nlines\tok", true)).toBe(false);
    expect(hasRefusedCharacter("family \u{1F468}\u200d\u{1F469}")).toBe(false);
    expect(hasRefusedCharacter("Salamat po! ₱150")).toBe(false);
  });

  it("normalises Philippine mobile numbers", () => {
    expect(phMobile("+63 917 123 4567")).toBe("09171234567");
    expect(phMobile("0917-123-4567")).toBe("09171234567");
    expect(phMobile("12345")).toBeNull();
  });

  it("reads peso amounts as centavos", () => {
    expect(pesosToCentavos("₱1,234.50")).toBe(123_450);
    expect(pesosToCentavos("150")).toBe(15_000);
    expect(pesosToCentavos("0.5")).toBe(50);
    expect(pesosToCentavos("1,23")).toBeNull();
    expect(pesosToCentavos("-5")).toBeNull();
    expect(pesosToCentavos("1.234")).toBeNull();
    expect(pesosToCentavos("abc")).toBeNull();
  });

  it("accepts only real calendar days", () => {
    expect(isoDay("2026-02-28")).toBe("2026-02-28");
    expect(isoDay("2026-02-30")).toBeNull();
    expect(isoDay("2026-2-3")).toBeNull();
  });
});

describe("field schemas", () => {
  it("takes an id as a number or digits", () => {
    expect(v.id().parse(12)).toBe(12);
    expect(v.id().parse(" 12 ")).toBe(12);
    for (const bad of [0, -1, 1.5, Number.NaN, "12abc", "", null, undefined, "99999999999", {}]) {
      expect(v.id().safeParse(bad).success, String(bad)).toBe(false);
    }
  });

  it("refuses a bad id in plain words", () => {
    const result = parseInput(v.id("That Ticket could not be found."), "abc");
    expect(result).toEqual({ ok: false, reason: "That Ticket could not be found." });
  });

  it("cleans and limits plain text", () => {
    const note = v.plainText({ label: "note", max: 10 });
    expect(note.parse("  hi  ")).toBe("hi");
    expect(note.safeParse("x".repeat(11)).error?.issues[0]?.message).toBe("Keep the note to 10 characters or fewer.");
    expect(note.safeParse("<b>").error?.issues[0]?.message).toBe("Write the note in plain text, without < or > or hidden characters.");
    expect(note.safeParse(42).success).toBe(false);
  });

  it("requires a reason and can keep an existing message word for word", () => {
    expect(v.reason().safeParse("   ").error?.issues[0]?.message).toBe("Enter the reason.");
    const kept = v.reason({ message: "Keep the reason under 500 characters, in plain text." });
    expect(kept.safeParse("a\u0007").error?.issues[0]?.message).toBe("Keep the reason under 500 characters, in plain text.");
  });

  it("drops odd characters from a search instead of refusing it", () => {
    expect(v.searchQuery(5).parse("  <ana>\u0000 lopez ")).toBe("ana l");
    expect(v.searchQuery().parse(undefined)).toBe("");
  });

  it("normalises money, phone, email and day", () => {
    expect(v.pesosInput().parse("₱2,500.50")).toBe(250_050);
    expect(v.pesosInput().safeParse("two").success).toBe(false);
    expect(v.phMobile().parse("+639171234567")).toBe("09171234567");
    expect(v.email().parse("  Ana@Example.COM ")).toBe("ana@example.com");
    expect(v.email().safeParse("not-an-email").success).toBe(false);
    expect(v.isoDay().safeParse("2026-02-30").success).toBe(false);
  });

  it("reports one message per field", () => {
    const schema = z.object({ subject: v.plainText({ label: "subject", max: 5, min: 1 }), customerId: v.id("Choose a Customer.") });
    expect(parseInput(schema, { subject: "", customerId: "x" })).toEqual({
      ok: false, reason: "Enter the subject.",
      fieldErrors: { subject: "Enter the subject.", customerId: "Choose a Customer." },
    });
  });

  it("turns a form into an object, keeping repeated names", () => {
    const form = new FormData();
    form.append("a", "1"); form.append("b", "x"); form.append("b", "y");
    expect(formObject(form)).toEqual({ a: "1", b: ["x", "y"] });
  });
});

describe("route helpers", () => {
  const schema = z.object({ ticketId: v.id("Choose a Ticket.") });

  it("answers malformed JSON with 400", async () => {
    const result = await readJson(new Request("http://x", { method: "POST", body: "{nope" }), schema);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(400);
  });

  it("answers an empty or wrong body with 400 and field messages", async () => {
    for (const body of ["", "null", JSON.stringify({ ticketId: "x" })]) {
      const result = await readJson(new Request("http://x", { method: "POST", body }), schema);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.response.status).toBe(400);
    }
    const result = await readJson(new Request("http://x", { method: "POST", body: JSON.stringify({ ticketId: "x" }) }), schema);
    if (!result.ok) expect(await result.response.json()).toEqual({ error: "Choose a Ticket.", fieldErrors: { ticketId: "Choose a Ticket." } });
  });

  it("reads a good body and query", async () => {
    const result = await readJson(new Request("http://x", { method: "POST", body: JSON.stringify({ ticketId: "7" }) }), schema);
    expect(result).toEqual({ ok: true, data: { ticketId: 7 } });
    expect(readQuery(new URLSearchParams("ticketId=8"), schema)).toEqual({ ok: true, data: { ticketId: 8 } });
  });

  it("makes another system's message safe to show", () => {
    expect(upstream("  <b>Order\u0000 not\n found</b> ", "x")).toBe("bOrder not found/b");
    expect(upstream(undefined, "The shop is unavailable.")).toBe("The shop is unavailable.");
    expect(upstream("   ", "fallback")).toBe("fallback");
    expect(upstream("a".repeat(400), "x")).toHaveLength(300);
  });
});

describe("storefront refunds", () => {
  it("keeps a good refund, cleans its failure reason and refuses a broken one", async () => {
    const { parseRefund } = await import("@/lib/storefront");
    const refund = { id: "r1", orderId: 7, source: "return", sourceId: "3", amountInCentavos: 15_000, rail: "xendit-refund", status: "failed",
      approvedByName: "Mario", createdAt: "2026-12-01T00:00:00Z", failureReason: "<b>Account\u0000 closed</b>" };
    expect(parseRefund(refund)).toMatchObject({ id: "r1", orderId: 7, failureReason: "bAccount closed/b", xenditId: null });
    expect(parseRefund({ ...refund, status: "teleported" })).toBeNull();
    expect(parseRefund({ ...refund, orderId: "7" })).toBeNull();
    expect(parseRefund(null)).toBeNull();
  });
});
