import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

import { shellPages } from "@/lib/portal/staff";

describe("Refund requests are for Manager-level Roles only (owner's decision, 2026-12-13)", () => {
  it.each(["CRMS Manager", "General Manager", "CEO", "VP", "Admin"])("%s holding Returns sees Refund requests", (role) => {
    expect(shellPages(["/orders", "/refund-requests"], role)).toContain("/refund-requests");
  });

  it("Staff never see Refund requests, even when the Portal grants Returns", () => {
    expect(shellPages(["/orders", "/refund-requests"], "Staff / Employee")).toEqual(["/orders"]);
  });
});
