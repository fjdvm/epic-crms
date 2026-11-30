// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

const { pathname } = vi.hoisted(() => ({ pathname: { current: "/dashboard" } }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

import { CopilotSlot } from "@/components/layout/app-shell";

function renderAt(path: string) {
  pathname.current = path;
  render(
    <CopilotSlot>
      <button type="button">Open Copilot</button>
    </CopilotSlot>,
  );
}

describe("The floating Copilot", () => {
  afterEach(cleanup);

  test.each(["/conversations", "/conversations/252"])("is hidden on %s, where it would cover Send", (path) => {
    renderAt(path);
    expect(screen.queryByRole("button", { name: "Open Copilot" })).toBeNull();
  });

  test.each(["/dashboard", "/tickets/252", "/conversations-report"])("shows on %s", (path) => {
    renderAt(path);
    expect(screen.getByRole("button", { name: "Open Copilot" })).toBeTruthy();
  });
});
