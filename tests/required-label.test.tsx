// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requiredMark } from "@/lib/required";

afterEach(cleanup);

it("draws the red asterisk after a required label, without changing its text", () => {
  render(<><Label required htmlFor="name">Account name</Label><Input id="name" aria-required /></>);
  const label = screen.getByText("Account name");
  expect(label.className).toContain("after:content-['*']");
  expect(label.className).toContain("after:text-destructive");
  expect(screen.getByLabelText("Account name").getAttribute("aria-required")).toBe("true");
});

it("leaves an optional label plain", () => {
  render(<Label htmlFor="note">Note</Label>);
  expect(screen.getByText("Note").className).not.toContain("after:content");
});

it("offers the same mark for legends and captions", () => {
  expect(requiredMark).toContain("after:content-['*']");
});
