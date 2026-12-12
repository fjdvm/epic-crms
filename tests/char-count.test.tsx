// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CharCount } from "@/components/ui/char-count";

afterEach(cleanup);

describe("CharCount", () => {
  it("shows the characters used out of the limit, with thousands separators", () => {
    render(<CharCount value="Prefers evening" max={2000} />);
    expect(screen.getByText("15/2,000")).toBeTruthy();
  });

  it("turns red at the limit", () => {
    render(<CharCount value="abcd" max={4} />);
    expect(screen.getByText("4/4").className).toContain("text-destructive");
  });
});
