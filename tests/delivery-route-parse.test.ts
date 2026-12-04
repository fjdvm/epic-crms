import { afterEach, describe, expect, it, vi } from "vitest";
import { parseRoute, readDeliveryRoute } from "@/lib/storefront";

describe("the road route from the storefront (#842)", () => {
  it("keeps a well-formed route and marks anything not stated as roads as approximate", () => {
    expect(parseRoute({ line: [[14.5, 121.1], [14.6, 121.2]], distanceMeters: 900, durationSeconds: 120, approximate: false }))
      .toEqual({ line: [[14.5, 121.1], [14.6, 121.2]], distanceMeters: 900, durationSeconds: 120, approximate: false });
    expect(parseRoute({ line: [[14.5, 121.1], [14.6, 121.2]] })?.approximate).toBe(true);
  });
  it("draws nothing from a malformed route, so the map falls back to the straight dashed line", () => {
    for (const bad of [null, "x", { line: [[14.5, 121.1]] }, { line: [[14.5, 121.1], [999, 1]] }, { line: [[14.5, 121.1], ["a", 1]] }]) expect(parseRoute(bad)).toBeNull();
  });
});

describe("reading the shop-to-pin route from the storefront (#842)", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const configure = () => { vi.stubEnv("CREOMS_STOREFRONT_URL", "https://shop.example.test"); vi.stubEnv("CREOMS_SERVICE_SECRET", "k".repeat(40)); };

  it("asks the storefront's internal route endpoint and parses the route", async () => {
    configure();
    const fetcher = vi.fn(async () => Response.json({ route: { line: [[14.5, 121.1], [14.6, 121.2]], distanceMeters: 900, durationSeconds: 120, approximate: false } }));
    vi.stubGlobal("fetch", fetcher);
    expect(await readDeliveryRoute(12)).toMatchObject({ approximate: false, distanceMeters: 900 });
    expect(String((fetcher.mock.calls[0] as unknown[])[0])).toBe("https://shop.example.test/api/internal/orders/12/route");
  });

  it("gives no route when the storefront refuses, answers nonsense, is unreachable or is not configured", async () => {
    configure();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Order was not found." }, { status: 404 })));
    expect(await readDeliveryRoute(12)).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ route: { line: "x" } })));
    expect(await readDeliveryRoute(12)).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect(await readDeliveryRoute(12)).toBeNull();
    vi.stubEnv("CREOMS_STOREFRONT_URL", "");
    expect(await readDeliveryRoute(12)).toBeNull();
  });
});
