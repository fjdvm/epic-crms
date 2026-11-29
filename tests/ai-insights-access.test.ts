import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));
const nav = vi.hoisted(() => ({ redirect: vi.fn(), requireModule: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: nav.redirect }));
vi.mock("@/lib/portal/staff", async (actual) => ({ ...(await actual<typeof import("@/lib/portal/staff")>()), requireModule: nav.requireModule }));

import FeedbackPage from "@/app/(app)/feedback/page";
import { canSeeAiInsights, shellPages } from "@/lib/portal/staff";

describe("AI Insights in the shell", () => {
  it("is added for Manager-level Roles and Admin who hold the Dashboard Module", () => {
    for (const role of ["CREOMS Manager", "General Manager", "CEO", "VP", "Admin"]) {
      expect(shellPages(["/dashboard"], role)).toContain("/dashboard/ai-insights");
      expect(canSeeAiInsights(role)).toBe(true);
    }
  });

  it("is never added for Staff, or without the Dashboard Module", () => {
    expect(shellPages(["/dashboard"], "Staff / Employee")).not.toContain("/dashboard/ai-insights");
    expect(canSeeAiInsights("Staff / Employee")).toBe(false);
    expect(shellPages(["/orders"], "CREOMS Manager")).not.toContain("/dashboard/ai-insights");
  });

  it("never adds Approvals: it is a Management page, listed only with that Module", () => {
    expect(shellPages(["/returns"], "Staff / Employee")).toEqual(["/returns"]);
    expect(shellPages(["/returns"], "CREOMS Manager")).toEqual(["/returns"]);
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
