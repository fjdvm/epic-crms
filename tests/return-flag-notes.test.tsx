// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

afterEach(cleanup);

import { ReturnFlagLegend, ReturnFlagNotes } from "@/features/returns/return-flag-notes";

describe("ReturnFlagNotes", () => {
  it("names the rule and links each earlier Return", () => {
    render(<ReturnFlagNotes flags={[
      { rule: "similar-photo", text: "An evidence photo looks like one already used on another Return.", earlier: [{ id: 4, number: "RMA-4" }] },
      { rule: "frequent-returns", text: "This Customer has 3 Returns in the last 90 days.", earlier: [{ id: 2, number: "RMA-2" }, { id: 3, number: "RMA-3" }] },
    ]} />);
    expect(screen.getByText("Similar photo")).toBeTruthy();
    expect(screen.getAllByText("3+ Returns in 90 days")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "RMA-4" }).getAttribute("href")).toBe("/refund-requests/4");
    expect(screen.getByRole("link", { name: "RMA-3" }).getAttribute("href")).toBe("/refund-requests/3");
  });

  it("on the Return is a two-column table, one row per earlier Return, in a box that scrolls", () => {
    const { container } = render(<ReturnFlagNotes flags={[
      { rule: "similar-photo", text: "An evidence photo looks like one already used on another Return.", earlier: Array.from({ length: 40 }, (_, i) => ({ id: i + 1, number: `RMA-${i + 1}` })) },
      { rule: "frequent-returns", text: "This Customer has 3 Returns in the last 90 days.", earlier: [] },
    ]} />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Return", "Description"]);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(41);
    expect(within(rows[0]).getByRole("link", { name: "RMA-1" }).getAttribute("href")).toBe("/refund-requests/1");
    expect(rows[0].textContent).toContain("An evidence photo looks like one already used on another Return.");
    expect(rows[40].textContent).toContain("–");
    expect(container.querySelector("[data-return-flags]")?.className).toContain("overflow-y-auto");
  });

  it("in a list row shows one coloured dot per flag, named for screen readers, with the earlier Returns on hover only", () => {
    const { container } = render(<ReturnFlagNotes compact flags={[
      { rule: "similar-photo", text: "An evidence photo looks like one already used on another Return.", earlier: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, number: `RMA-${i + 1}` })) },
      { rule: "frequent-returns", text: "This Customer has 3 Returns in the last 90 days.", earlier: [{ id: 2, number: "RMA-2" }, { id: 3, number: "RMA-3" }] },
    ]} />);
    expect(screen.getByText("Similar photo · 12")).toBeTruthy();
    expect(screen.getByText("3+ Returns in 90 days · 2")).toBeTruthy();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    const titles = [...container.querySelectorAll("li")].map((li) => li.getAttribute("title"));
    expect(titles[0]).toBe("Similar photo. Earlier: RMA-1, RMA-2, RMA-3, RMA-4, RMA-5, RMA-6, RMA-7, RMA-8, RMA-9, RMA-10 +2 more");
    expect(titles[1]).toBe("3+ Returns in 90 days. Earlier: RMA-2, RMA-3");
    expect(container.querySelector('[data-dot="similar-photo"]')?.className).toContain("bg-[#dc2626]");
    expect(container.querySelector('[data-dot="frequent-returns"]')?.className).toContain("bg-[#f59e0b]");
  });

  it("in a list row shows a green dot when a Return has no flags", () => {
    const { container } = render(<ReturnFlagNotes compact flags={[]} />);
    expect(screen.getByText("No flags")).toBeTruthy();
    expect(container.querySelector("[data-return-flags-clear] [aria-hidden]")?.className).toContain("bg-[#16a34a]");
  });

  it("the legend says what each dot colour means", () => {
    const { container } = render(<ReturnFlagLegend />);
    const text = container.textContent ?? "";
    expect(text).toContain("Similar photo: an evidence photo looks like one on another Return");
    expect(text).toContain("3+ Returns in 90 days: this Customer asked for 3 or more Returns in 90 days");
    expect(text).toContain("No flags: nothing to check");
    const dots = [...container.querySelectorAll("[aria-hidden]")].map((d) => d.className);
    expect(dots.map((c) => c.match(/bg-\[#\w+\]/)?.[0])).toEqual(["bg-[#dc2626]", "bg-[#f59e0b]", "bg-[#16a34a]"]);
  });

  it("renders nothing without flags", () => {
    const { container } = render(<ReturnFlagNotes flags={[]} />);
    expect(container.innerHTML).toBe("");
  });
});
