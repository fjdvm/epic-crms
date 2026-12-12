import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "..", "app", "globals.css"), "utf8");

describe("no visible scrollbars", () => {
  it("hides the scrollbar on every element in Firefox and Chromium", () => {
    expect(css).toMatch(/\*\s*\{\s*scrollbar-width:\s*none;\s*\}/);
    expect(css).toMatch(/\*::-webkit-scrollbar\s*\{\s*display:\s*none;\s*\}/);
  });
});
