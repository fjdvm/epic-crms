import { describe, expect, it } from "vitest";

import { formatPesos } from "@/features/customer-profiles/format";
import { RIDER_PHONE_REASON, riderNameInput, riderPhoneInput, riderProblem } from "@/features/orders/dispatch-record";

describe("every peso amount shows 2 decimals (owner's rule, 2026-12-09)", () => {
  it("formats whole and part pesos with their centavos and a thousands separator", () => {
    expect(formatPesos(6_141_300)).toBe("₱61,413.00");
    expect(formatPesos(21_900)).toBe("₱219.00");
    expect(formatPesos(1_848)).toBe("₱18.48");
    expect(formatPesos(0)).toBe("₱0.00");
  });
});

describe("Rider contact keeps only an 11-digit mobile number", () => {
  it("drops letters and symbols and stops at 11 digits", () => {
    expect(riderPhoneInput("2222222222222222222222")).toBe("22222222222");
    expect(riderPhoneInput("0917-123-4567 ext 9")).toBe("09171234567");
    expect(riderPhoneInput("abc")).toBe("");
  });

  it("turns a pasted +63 number into 09…", () => {
    expect(riderPhoneInput("+63 917 123 4567")).toBe("09171234567");
  });

  it("refuses a number that does not start with 09 or is short", () => {
    expect(riderProblem("phone", riderPhoneInput("08171234567"))).toBe(RIDER_PHONE_REASON);
    expect(riderProblem("phone", riderPhoneInput("097"))).toBe(RIDER_PHONE_REASON);
    expect(riderProblem("phone", riderPhoneInput("09171234567"))).toBeNull();
  });
});

describe("Rider name keeps only what a name may have", () => {
  it("drops digits and symbols as they are typed or pasted", () => {
    expect(riderNameInput("23233423ssdfsdfd")).toBe("ssdfsdfd");
    expect(riderNameInput("Juan2 Dela Cruz!")).toBe("Juan Dela Cruz");
    expect(riderNameInput("Ma. Niña O'Neil-Santos")).toBe("Ma. Niña O'Neil-Santos");
  });
});
