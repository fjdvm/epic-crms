// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { RateLimitBanner } from "@/components/rate-limit/rate-limit-banner";
import { announceRateLimit, bannerCopy, noticeFromResponse } from "@/lib/rate-limit/notice";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the banner's words", () => {
  test.each([
    [{ scope: "burst" } as const, "You're going a bit fast. Try again in 42s."],
    [{ scope: "ai_minute" } as const, "Too many questions at once. Wait 42s."],
    [{ scope: "ai_daily" } as const, "You've used today's questions. They reset at midnight (Manila)."],
    [{ scope: "ai_unavailable" } as const, "The assistant is busy right now. You can still send your question to our team."],
  ])("%o", (notice, words) => {
    expect(bannerCopy(notice, 42)).toBe(words);
  });
});

describe("reading a 429", () => {
  test("takes the scope and wait from its JSON body", async () => {
    const response = Response.json({ error: "rate_limited", scope: "ai_minute", retryAfter: 30 }, { status: 429 });
    expect(await noticeFromResponse(response)).toEqual({ scope: "ai_minute", retryAfter: 30, resetsAt: undefined });
  });

  test("a plain 429 with only Retry-After, as a Server Action sees it, is a burst", async () => {
    const response = new Response("Too many", { status: 429, headers: { "Retry-After": "12" } });
    expect(await noticeFromResponse(response)).toEqual({ scope: "burst", retryAfter: 12, resetsAt: undefined });
  });

  test("leaves the body readable for the caller", async () => {
    const response = Response.json({ scope: "burst", retryAfter: 5 }, { status: 429 });
    await noticeFromResponse(response);
    expect(await response.json()).toEqual({ scope: "burst", retryAfter: 5 });
  });

  test("ignores other statuses", async () => {
    expect(await noticeFromResponse(new Response("ok"))).toBeNull();
  });
});

describe("the banner", () => {
  test("shows on a limit, counts down, and hides when the wait is over", () => {
    vi.useFakeTimers();
    render(<RateLimitBanner />);
    act(() => announceRateLimit({ scope: "burst", retryAfter: 3 }));
    expect(screen.getByRole("status").textContent).toContain("Try again in 3s.");
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole("status").textContent).toContain("Try again in 2s.");
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.queryByRole("status")).toBeNull();
  });

  test("the daily notice stays until dismissed", () => {
    vi.useFakeTimers();
    render(<RateLimitBanner />);
    act(() => announceRateLimit({ scope: "ai_daily" }));
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByRole("status").textContent).toContain("reset at midnight");
    act(() => screen.getByRole("button", { name: "Dismiss" }).click());
    expect(screen.queryByRole("status")).toBeNull();
  });
});
