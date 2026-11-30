import { describe, expect, it } from "vitest";

import nextConfig from "../next.config";

describe("Delivery and Transactions URLs (owner's decision, 2026-11-30)", () => {
  it("sends old Fulfilment and Payments links, and their sub-pages, to the new pages for good", async () => {
    const redirects = await nextConfig.redirects!();
    for (const [source, destination] of [
      ["/fulfilment", "/delivery"], ["/fulfilment/:path*", "/delivery/:path*"],
      ["/payments", "/transactions"], ["/payments/:path*", "/transactions/:path*"],
    ]) {
      expect(redirects).toContainEqual({ source, destination, permanent: true });
    }
  });
});
