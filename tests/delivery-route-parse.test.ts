import { describe, expect, it } from "vitest";
import { parseRoute } from "@/lib/storefront";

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
