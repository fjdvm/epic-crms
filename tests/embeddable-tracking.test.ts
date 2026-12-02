import { describe, expect, it } from "vitest";
import { embeddableTrackingUrl } from "@/lib/couriers/embeddable";

describe("which courier pages are framed inside CREOMS (#842)", () => {
  it.each([
    ["https://share.lalamove.com/?PH123", true],
    ["https://www.lalamove.com/track/abc", true],
    ["https://express.grab.com/track/abc", true],
    ["https://evil-lalamove.com/x", false],
    ["https://lalamove.com.evil.test/x", false],
    ["http://share.lalamove.com/x", false],
    ["https://user:pw@share.lalamove.com/x", false],
    ["javascript:alert(1)", false],
    ["not a link", false],
    [null, false],
  ])("%s → framed: %s", (url, framed) => {
    expect(embeddableTrackingUrl(url) !== null).toBe(framed);
  });
});
