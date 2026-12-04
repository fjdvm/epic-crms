// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import CommerceSettingsLoading from "@/app/(app)/management/commerce-settings/loading";

afterEach(cleanup);

describe("the Settings loading state", () => {
  it("shows the skeleton at once, with the title and no tabs", () => {
    render(<CommerceSettingsLoading />);

    expect(screen.getByRole("status", { name: "Loading Settings" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
    expect(screen.queryByText("Payment Management")).toBeNull();
  });

  it("mirrors the page: Orders (two cards), Tickets (one), Working hours (two), then the wide Automatic checks card, and no Payment accounts", () => {
    render(<CommerceSettingsLoading />);

    expect(screen.getAllByTestId("settings-card-skeleton")).toHaveLength(6);
    expect(screen.queryByText(/payment accounts/i)).toBeNull();
  });
});
