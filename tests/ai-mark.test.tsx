// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AiMark, AiPill } from "@/components/ui/ai-mark";

afterEach(cleanup);

describe("AiMark", () => {
  it("renders a decorative sparkle by default", () => {
    const { container } = render(<AiMark />);
    expect(container.querySelector("[data-ai-mark] svg")).not.toBeNull();
    expect(screen.queryByText("AI")).toBeNull();
  });

  it("names itself AI for screen readers when labelled", () => {
    render(<AiMark label />);
    expect(screen.getByText("AI")).toBeTruthy();
  });
});

describe("AiPill", () => {
  it("shows AI-written with a sparkle by default", () => {
    const { container } = render(<AiPill />);
    expect(screen.getByText("AI-written")).toBeTruthy();
    expect(container.querySelector("[data-ai-mark]")).not.toBeNull();
  });

  it("shows its own text", () => {
    render(<AiPill>AI-written draft</AiPill>);
    expect(screen.getByText("AI-written draft")).toBeTruthy();
  });
});
