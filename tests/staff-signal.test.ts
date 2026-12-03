import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { scheduled } = vi.hoisted(() => ({ scheduled: [] as (() => Promise<void>)[] }));
vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => scheduled.push(task) }));

import { postStaffListChanged, signalStaff } from "@/features/live/staff-signal";

beforeEach(() => {
  scheduled.length = 0;
  vi.stubEnv("CREOMS_GATEWAY_URL", "https://gateway.test/");
  vi.stubEnv("CREOMS_GATEWAY_CALLER_KEY", "crms-key");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("posts only the list's name to the gateway with the CREOMS Caller key", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));
  await postStaffListChanged("tickets", fetcher);
  const [url, init] = fetcher.mock.calls[0];
  expect(url).toBe("https://gateway.test/notifications/staff/changed");
  expect(init?.body).toBe(JSON.stringify({ topic: "tickets" }));
  expect(new Headers(init?.headers).get("authorization")).toBe("Bearer crms-key");
});

it("sends after the response and never throws when the gateway refuses", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetcher);
  signalStaff("customers");
  expect(fetcher).not.toHaveBeenCalled();
  await expect(scheduled[0]()).resolves.toBeUndefined();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledWith("Staff customers signal could not be sent", expect.any(Error));
});
