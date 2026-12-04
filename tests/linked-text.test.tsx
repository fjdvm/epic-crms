// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LinkedText } from "@/components/shared/linked-text";

afterEach(cleanup);

const renderText = (text: string) => render(<p data-testid="p"><LinkedText text={text} /></p>);

describe("LinkedText", () => {
  it("links each address and keeps the words around them", () => {
    renderText("Track: https://a.example/x?y=1 or http://b.example, thanks");

    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["https://a.example/x?y=1", "http://b.example"]);
    expect(screen.getByTestId("p").textContent).toBe("Track: https://a.example/x?y=1 or http://b.example, thanks");
  });

  it("leaves a sentence's closing punctuation outside the link", () => {
    renderText("See (https://a.example/path).");

    expect(screen.getByRole("link").getAttribute("href")).toBe("https://a.example/path");
    expect(screen.getByTestId("p").textContent).toBe("See (https://a.example/path).");
  });

  it("never makes a link from anything but http(s)", () => {
    renderText("javascript:alert(1) and ftp://x.example and <b>bold</b>");

    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByTestId("p").querySelector("b")).toBeNull();
  });

  it("keeps plain text as it is", () => {
    renderText("Line one\nLine two");

    expect(screen.getByTestId("p").textContent).toBe("Line one\nLine two");
  });
});
