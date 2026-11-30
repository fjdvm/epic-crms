// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/crms-db", () => ({ crmsDatabase: () => ({}) }));
vi.mock("@/features/ai-insights/advisor/log", () => ({ ADVISOR_DAILY_CAP: 40, questionsLeftToday: vi.fn(async () => 12) }));

import { Copilot, CopilotPlaceholder } from "@/features/ai-insights/advisor/copilot";

afterEach(cleanup);

const ada = { name: "Ada Okafor", id: "ada", username: "ada.okafor", email: "ada@brenraphaels.test", role: "Customer Support" };

describe("Copilot on every page", () => {
  it("renders nothing for someone who may not open AI insights", () => {
    expect(Copilot({ staff: ada, permittedPages: ["/dashboard", "/orders"] })).toBeNull();
  });

  it("shows the circle at once while today's questions left load", () => {
    render(<CopilotPlaceholder />);
    expect(document.querySelector(".fixed.rounded-full")).not.toBeNull();
  });

  it("is offered to anyone who may open AI insights", () => {
    expect(Copilot({ staff: ada, permittedPages: ["/dashboard", "/dashboard/ai-insights"] })).not.toBeNull();
  });
});
