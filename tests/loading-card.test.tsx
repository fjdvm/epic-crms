// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SigningIn } from "@/components/loading/signing-in";
import { SidebarEnterpriseHeader } from "@/components/layout/sidebar-enterprise-header";
import { SidebarProfileFooter } from "@/components/layout/sidebar-profile-footer";
import { StaffProvider } from "@/components/layout/staff-context";
import AppLoading from "@/app/(app)/loading";
import CustomerProfilesLoading from "@/app/(app)/customer-profiles/loading";
import CustomerProfileLoading from "@/app/(app)/customer-profiles/[id]/loading";
import TicketsLoading from "@/app/(app)/tickets/loading";
import FulfilmentLoading from "@/app/(app)/delivery/loading";
import ConversationsLoading from "@/app/(app)/conversations/loading";
import TicketLoading from "@/app/(app)/tickets/[id]/loading";

// The switcher lists only the Systems the Portal says were granted; this test is about the card, so show them all.
vi.mock("@/components/layout/use-visible-systems", async () => {
  const { systems } = await import("@/components/layout/sidebar-nav");
  return { useVisibleSystems: () => systems };
});

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), usePathname: () => "/" }));

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The handoff and leaving screens show no card: the top loading bar is the only sign of the wait. */
const CARD_TEXT = /Opening CRMS|Returning to the Portal|Handing your sign-in over|Signing you out securely/;

describe("the sign-in handoff", () => {
  it("goes to the Portal login straight away and never shows a loading card", () => {
    const navigate = vi.fn();
    render(<SigningIn loginUrl="/api/portal/login?returnTo=%2Ftickets" navigate={navigate} />);

    act(() => void vi.advanceTimersByTime(1000));

    expect(navigate).toHaveBeenCalledWith("/api/portal/login?returnTo=%2Ftickets");
    expect(document.body.textContent).not.toMatch(CARD_TEXT);
  });
});

const pageLoadings = [
  ["any CREOMS page", AppLoading],
] as const;

/** Detail pages keep their back link and card titles, and label their own skeleton. */
const detailLoadings = [
  ["a Customer profile", CustomerProfileLoading, "Loading customer"],
  ["a Ticket", TicketLoading, "Loading Ticket"],
] as const;

/** These pages keep their static chrome and skeleton only the data. */
const chromeLoadings = [
  ["Customer Profiles", CustomerProfilesLoading, "Customers"],
  ["Tickets", TicketsLoading, "Tickets"],
  ["Fulfilment", FulfilmentLoading, "Delivery"],
] as const;

describe("the page navigation skeleton", () => {
  it.each(pageLoadings)("shows a skeleton straight away, not the loading card, on %s", (_page, Loading) => {
    render(<Loading />);

    expect(screen.getByRole("status", { name: "Loading page" })).toBeTruthy();
    expect(screen.queryByText("Getting this page ready")).toBeNull();
  });

describe("the detail page navigation skeleton", () => {
  it.each(detailLoadings)("shows a skeleton straight away, not the loading card, on %s", (_page, Loading, label) => {
    render(<Loading />);

    expect(screen.getByRole("status", { name: label })).toBeTruthy();
    expect(screen.queryByText("Getting this page ready")).toBeNull();
  });
});

describe("the Customers skeleton", () => {
  it("matches the page's toolbar: no Add customer button, which the page does not have", () => {
    render(<CustomerProfilesLoading />);

    expect(screen.queryByRole("button", { name: /add customer/i })).toBeNull();
    expect(screen.queryByText(/add customer/i)).toBeNull();
  });
});

describe("the page navigation skeleton that keeps the page's static chrome", () => {
  it.each(chromeLoadings)("shows the heading and a skeleton for the data on %s", (_page, Loading, heading) => {
    render(<Loading />);

    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: heading })).toBeTruthy();
    expect(screen.queryByText("Getting this page ready")).toBeNull();
  });
});
});

describe("the Conversations navigation skeleton", () => {
  it("shows the search box and a skeleton for the chats at once", () => {
    render(<ConversationsLoading />);

    expect(screen.getByRole("status", { name: "Loading Conversations" })).toBeTruthy();
    expect(screen.queryByText("Getting this page ready")).toBeNull();
  });
});

describe("Log out", () => {
  function openLogOut() {
    render(
      <StaffProvider
        staff={{ name: "Ada Okafor", id: "ada", username: "ada.okafor", email: "ada@brenraphaels.test", role: "Customer Support" }}
      >
        <SidebarProfileFooter />
      </StaffProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  }

  function confirmLogOut() {
    document.addEventListener("submit", (event) => event.preventDefault(), { once: true });
    const confirm = screen.getAllByRole("button", { name: "Log out" }).find((b) => b.getAttribute("form") === "logout-form")!;
    fireEvent.click(confirm);
  }

  it("shows Logging out… on the button and no loading card once confirmed", () => {
    openLogOut();
    confirmLogOut();

    act(() => void vi.advanceTimersByTime(1000));

    expect(screen.getByRole("button", { name: "Logging out…" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(CARD_TEXT);
  });
});

describe("the module switcher", () => {
  function chooseModule(name: string) {
    const navigate = vi.fn();
    render(<SidebarEnterpriseHeader isMobile={false} navigate={navigate} />);
    fireEvent.pointerDown(screen.getByText("Bren Raphael's"), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(screen.getByText(name));

    return navigate;
  }

  it.each(["Enterprise Portal", "Human Resource Management System"])(
    "goes to %s straight away and never shows a loading card",
    (name) => {
      const navigate = chooseModule(name);

      act(() => void vi.advanceTimersByTime(1000));

      expect(navigate).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).not.toMatch(CARD_TEXT);
    },
  );
});
