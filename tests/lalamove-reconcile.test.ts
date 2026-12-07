import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { reconcileStorefrontLalamove } from "@/lib/storefront";
import { FAKE_SERVICE_SECRET, FAKE_STOREFRONT_URL } from "./fake-storefront";

/** A Lalamove delivery completed while its webhook was missed reaches Completed when Staff open Orders or Delivery. */
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("reconcileStorefrontLalamove", () => {
  it("asks the storefront once, with the service credential", async () => {
    vi.stubEnv("CREOMS_STOREFRONT_URL", FAKE_STOREFRONT_URL);
    vi.stubEnv("CREOMS_SERVICE_SECRET", FAKE_SERVICE_SECRET);
    const fetch = vi.fn(async () => Response.json({ changed: 1, delivered: [5641] }));
    vi.stubGlobal("fetch", fetch);
    await reconcileStorefrontLalamove();
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe(`${FAKE_STOREFRONT_URL}/api/internal/lalamove/reconcile`);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toMatch(/^Bearer /);
  });

  it("a storefront error or outage is logged and never thrown, so the page is unaffected", async () => {
    vi.stubEnv("CREOMS_STOREFRONT_URL", FAKE_STOREFRONT_URL);
    vi.stubEnv("CREOMS_SERVICE_SECRET", FAKE_SERVICE_SECRET);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    await expect(reconcileStorefrontLalamove()).resolves.toBeUndefined();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "x" }, { status: 503 })));
    await expect(reconcileStorefrontLalamove()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("does nothing when the storefront is not configured", async () => {
    vi.stubEnv("CREOMS_STOREFRONT_URL", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await reconcileStorefrontLalamove();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("the Orders and Delivery pages start it after rendering, never waiting on it", () => {
    for (const page of ["app/(app)/orders/page.tsx", "app/(app)/delivery/page.tsx"]) {
      const source = readFileSync(page, "utf8");
      expect(source).toContain("after(reconcileStorefrontLalamove)");
      expect(source).not.toContain("await reconcileStorefrontLalamove");
    }
  });
});
