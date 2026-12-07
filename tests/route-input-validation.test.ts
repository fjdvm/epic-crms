import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";

const { requireModule, openComplaintThemes } = vi.hoisted(() => ({ requireModule: vi.fn(), openComplaintThemes: vi.fn() }));
vi.mock("@/lib/portal/staff", () => ({ requireModule }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: vi.fn() }));
vi.mock("@/lib/tickets-db", () => ({ ticketsDatabase: vi.fn() }));
vi.mock("@/lib/rate-limit/ai-gate", () => ({ aiGateFor: vi.fn() }));
vi.mock("@/features/feedback/complaint-themes", () => ({ openComplaintThemes }));

import { POST as complaintThemes } from "@/app/api/feedback/complaint-themes/route";
import { GET as psgc } from "@/app/api/psgc/route";

it("refuses a complaint-themes period on a day that does not exist", async () => {
  requireModule.mockResolvedValue({ id: "m1", name: "Mario", role: "CREOMS Manager" });
  const response = await complaintThemes(new Request("http://creoms/api/feedback/complaint-themes", {
    method: "POST", headers: { "x-creoms-complaint-themes": "1" }, body: JSON.stringify({ from: "2026-02-30", to: "2026-03-05" }),
  }));
  expect(response.status).toBe(400);
  expect(openComplaintThemes).not.toHaveBeenCalled();
});

it("lists nothing for a PSGC code that is not digits, and still takes the no-province choice", async () => {
  const get = (query: string) => psgc(new NextRequest(`http://creoms/api/psgc?${query}`));
  expect(await (await get("level=province&region=../../etc")).json()).toEqual({ options: [] });
  const independent = await (await get("level=city&region=130000000&province=none")).json();
  expect(independent.options.length).toBeGreaterThan(0);
});
