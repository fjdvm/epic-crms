import { describe, expect, it } from "vitest";

import { formatMobile } from "@/features/customer-profiles/mobile";

describe("formatMobile", () => {
  it.each(["09171234567", "+639171234567", "639171234567", "+63 917 123 4567", "0917-123-4567"])(
    "shows %s as 0917 123 4567",
    (raw) => expect(formatMobile(raw)).toBe("0917 123 4567"),
  );

  it("leaves a number that is not a PH mobile as it was saved", () => {
    expect(formatMobile("+1 415 555 0100")).toBe("+1 415 555 0100");
  });

  it("shows nothing for a missing number", () => {
    expect(formatMobile(null)).toBe("");
    expect(formatMobile("")).toBe("");
  });
});
