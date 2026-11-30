// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DeliveryViewToggle, parseDeliveryView } from "@/features/orders/delivery-view-toggle";
import { rememberView } from "@/features/orders/remember-view";
import { resolveView, viewCookie } from "@/features/orders/view-preference";

vi.mock("@/features/orders/remember-view", () => ({ rememberView: vi.fn(async () => {}) }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("resolveView", () => {
  it("takes the URL's view over the remembered one, both ways", () => {
    expect(resolveView("list", "cards")).toBe("list");
    expect(resolveView("cards", "list")).toBe("cards");
    expect(resolveView(["cards", "list"], undefined)).toBe("cards");
  });

  it("opens the remembered view when the URL names none", () => {
    expect(resolveView(undefined, "cards")).toBe("cards");
    expect(resolveView("", "cards")).toBe("cards");
  });

  it("falls back to the list for anything else", () => {
    expect(resolveView(undefined, undefined)).toBe("list");
    expect(resolveView("grid", "tiles")).toBe("list");
  });

  it("writes a cookie for the whole site that lasts a year", () => {
    expect(viewCookie("delivery", "cards")).toBe("creoms-delivery-view=cards; path=/; max-age=31536000; samesite=lax");
  });
});

describe("the Delivery view toggle", () => {
  it("opens the remembered view when the URL names none", () => {
    expect(parseDeliveryView(undefined, "cards")).toBe("cards");
    expect(parseDeliveryView("list", "cards")).toBe("list");
  });

  it("names its view in both links, since bare /delivery opens the remembered one", () => {
    render(<DeliveryViewToggle view="cards" />);
    expect(screen.getByRole("link", { name: "List view" }).getAttribute("href")).toBe("/delivery?view=list");
    expect(screen.getByRole("link", { name: "Card view" }).getAttribute("href")).toBe("/delivery?view=cards");
  });

  it("remembers the view picked, apart from the Orders page's", () => {
    render(<DeliveryViewToggle view="list" />);
    fireEvent.click(screen.getByRole("link", { name: "Card view" }));
    expect(document.cookie).toContain("creoms-delivery-view=cards");
    expect(document.cookie).not.toContain("creoms-orders-view");
    expect(rememberView).toHaveBeenCalledWith("delivery", "cards");
  });
});
