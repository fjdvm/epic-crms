// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SidebarProfileFooter } from "@/components/layout/sidebar-profile-footer";
import { StaffProvider } from "@/components/layout/staff-context";
import { roleLabel, shopRole } from "@/lib/portal/roles";

afterEach(cleanup);

describe("roleLabel", () => {
  it("shows a stored CRMS Role as CREOMS and leaves other Roles alone", () => {
    expect(roleLabel("CRMS Manager")).toBe("CREOMS Manager");
    expect(roleLabel("CREOMS Manager")).toBe("CREOMS Manager");
    expect(roleLabel("Staff/Employee")).toBe("Staff/Employee");
    expect(shopRole("CRMS Manager")).toBe("manager");
  });

  it("names the signed-in CRMS Manager as a CREOMS Manager in the sidebar", () => {
    render(
      <StaffProvider staff={{ id: "p", name: "Paola Galvez", username: "2026-PG-015", email: "p@example.com", role: "CRMS Manager" }}>
        <SidebarProfileFooter />
      </StaffProvider>,
    );
    expect(screen.getByText("CREOMS Manager")).toBeTruthy();
    expect(screen.queryByText("CRMS Manager")).toBeNull();
  });
});
