import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));
const nav = vi.hoisted(() => ({ redirect: vi.fn(), requireModule: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: nav.redirect }));
vi.mock("@/lib/portal/staff", async (actual) => ({ ...(await actual<typeof import("@/lib/portal/staff")>()), requireModule: nav.requireModule }));

import FeedbackPage from "@/app/(app)/feedback/page";
import { canSeeAiInsights, shellPages } from "@/lib/portal/staff";

describe("AI Insights in the shell", () => {
  it("is added for every Role that holds the Dashboard Module, Staff included (owner's decision, 2026-11-30)", () => {
    for (const role of ["Staff / Employee", "CREOMS Manager", "General Manager", "CEO", "VP", "Admin"]) {
      expect(shellPages(["/dashboard"], role)).toContain("/dashboard/ai-insights");
      expect(canSeeAiInsights(role)).toBe(true);
    }
  });

  it("is never added without the Dashboard Module", () => {
    expect(shellPages(["/orders"], "Staff / Employee")).not.toContain("/dashboard/ai-insights");
    expect(shellPages(["/orders"], "CREOMS Manager")).not.toContain("/dashboard/ai-insights");
  });

  it("never adds Approvals: it is a Management page, listed only with that Module", () => {
    // Refund requests are for Manager-level Roles only (2026-12-13).
    expect(shellPages(["/refund-requests"], "Staff / Employee")).toEqual([]);
    expect(shellPages(["/refund-requests"], "CREOMS Manager")).toEqual(["/refund-requests"]);
  });
});

describe("the old Feedback page", () => {
  it("checks the Feedback area and sends whoever passes to the Feedback cards", async () => {
    nav.redirect.mockClear();
    nav.requireModule.mockResolvedValueOnce({ id: "s1", name: "Rhea", role: "CREOMS Manager" });
    await FeedbackPage();
    expect(nav.requireModule).toHaveBeenLastCalledWith("Feedback");
    expect(nav.redirect).toHaveBeenCalledWith("/dashboard/ai-insights?category=feedback");
  });
});
