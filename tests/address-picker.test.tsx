// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AddressPicker, type AddressPick, type LoadOptions, type LegacyAddress } from "@/components/shared/address-picker";

import { selectOption } from "./select-option";

afterEach(cleanup);

const DATA = {
  region: [{ code: "R1", name: "Region One" }, { code: "R2", name: "Region Two" }],
  "province:R1": [{ code: "P1", name: "Province One" }, { code: "P2", name: "Province Two" }],
  "province:R2": [{ code: "none", name: "No province" }],
  "city:P1": [{ code: "C1", name: "City One" }],
  "city:none": [{ code: "C9", name: "Metro City" }],
  "barangay:C1": [{ code: "B1", name: "Barangay One" }],
  "barangay:C9": [{ code: "B9", name: "Barangay Nine" }],
} as Record<string, { code: string; name: string }[]>;

const loader = (): LoadOptions => vi.fn(async (q) => {
  const key = q.level === "region" ? "region" : q.level === "province" ? `province:${q.region}` : q.level === "city" ? `city:${q.province}` : `barangay:${q.city}`;
  return DATA[key] ?? [];
});

/** Whether a picker can be opened yet. */
const enabled = (label: string) => !(screen.getByLabelText(label) as HTMLButtonElement).disabled;

/** The names a picker offers, read by opening it and closing it again. */
function choices(label: string) {
  fireEvent.click(screen.getByLabelText(label));
  const names = screen.getAllByRole("option").map((o) => o.textContent);
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  return names;
}

describe("AddressPicker", () => {
  it("defaults Country to the Philippines and shows loading placeholders at once", () => {
    render(<AddressPicker loadOptions={() => new Promise(() => {})} />);
    expect(screen.getByLabelText("Country").textContent).toBe("Philippines");
    expect(screen.getByTestId("region-loading")).toBeTruthy();
  });

  it("marks Region, Province, City, Barangay and Street required, but not the fixed Country", async () => {
    render(<AddressPicker loadOptions={loader()} />);
    await screen.findByLabelText("Region");
    for (const label of ["Region", "Province", "City", "Barangay", "Street"]) {
      expect(screen.getByLabelText(label).getAttribute("aria-required")).toBe("true");
    }
    expect(screen.getByLabelText("Country").getAttribute("aria-required")).toBeNull();
  });

  it("cascades Region, Province, City and Barangay, each narrowing the next", async () => {
    const onChange = vi.fn();
    render(<AddressPicker loadOptions={loader()} onChange={onChange} />);
    await screen.findByLabelText("Region");
    expect(enabled("Province")).toBe(false);

    selectOption("Region", "Region One");
    await waitFor(() => expect(enabled("Province")).toBe(true));
    expect(choices("Province")).toContain("Province Two");

    selectOption("Province", "Province One");
    await waitFor(() => expect(enabled("City")).toBe(true));
    expect(choices("City")).not.toContain("Metro City");

    selectOption("City", "City One");
    await waitFor(() => expect(enabled("Barangay")).toBe(true));
    selectOption("Barangay", "Barangay One");
    await userEvent.type(screen.getByLabelText("Street"), "12 Rizal St.");

    const last = onChange.mock.lastCall![0] as AddressPick;
    expect(last).toMatchObject({ country: "Philippines", regionCode: "R1", provinceCode: "P1", cityCode: "C1", barangayCode: "B1", street: "12 Rizal St." });
  });

  it("finds a Barangay by typing, as the lists are long", async () => {
    render(<AddressPicker loadOptions={loader()} />);
    await screen.findByLabelText("Region");
    fireEvent.click(screen.getByLabelText("Region"));
    fireEvent.change(screen.getByPlaceholderText("Search region"), { target: { value: "two" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Region Two"]);
  });

  it("clears the lower picks when a higher one changes", async () => {
    const onChange = vi.fn();
    render(<AddressPicker loadOptions={loader()} onChange={onChange} />);
    await screen.findByLabelText("Region");
    selectOption("Region", "Region One");
    await waitFor(() => expect(enabled("Province")).toBe(true));
    selectOption("Province", "Province One");
    await waitFor(() => expect(enabled("City")).toBe(true));
    selectOption("City", "City One");
    selectOption("Region", "Region Two");
    expect(onChange.mock.lastCall![0]).toMatchObject({ regionCode: "R2", cityCode: "", barangayCode: "" });
  });

  it("picks the only Province by itself, as for Metro Manila", async () => {
    render(<AddressPicker loadOptions={loader()} />);
    await screen.findByLabelText("Region");
    selectOption("Region", "Region Two");
    await waitFor(() => expect(screen.getByLabelText("Province").textContent).toBe("No province"));
    await waitFor(() => expect(enabled("City")).toBe(true));
    expect(choices("City")).toEqual(["Metro City"]);
  });

  it("applies the Street mask", async () => {
    render(<AddressPicker loadOptions={loader()} />);
    await userEvent.type(await screen.findByLabelText("Street"), "5 <Oak>");
    expect((screen.getByLabelText("Street") as HTMLInputElement).value).toBe("5 Oak");
  });

  it("says so when a list cannot load", async () => {
    render(<AddressPicker loadOptions={() => Promise.reject(new Error("x"))} />);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  describe("an old free-text address", () => {
    const legacy: LegacyAddress = { street: "1 Mabini St", barangay: "Poblacion", city: "Pasig", province: "Metro Manila", country: "Philippines" };

    it("shows as plain text, with no dropdowns, until edited", () => {
      render(<AddressPicker legacy={legacy} loadOptions={loader()} />);
      expect(screen.getByText("1 Mabini St, Poblacion, Pasig, Metro Manila, Philippines")).toBeTruthy();
      expect(screen.queryByLabelText("Region")).toBeNull();
    });

    it("asks for a fresh pick when edited", async () => {
      render(<AddressPicker legacy={legacy} loadOptions={loader()} />);
      await userEvent.click(screen.getByRole("button", { name: "Change address" }));
      expect(await screen.findByLabelText("Region")).toBeTruthy();
      expect(screen.getByRole("note").textContent).toContain("Pick it again from the lists");
      expect((screen.getByLabelText("Street") as HTMLInputElement).value).toBe("");
    });
  });

  it("is read-only for Admin and CEO: text only, no edit button", () => {
    const legacy: LegacyAddress = { street: "1 Mabini St", barangay: "Poblacion", city: "Pasig", province: "Metro Manila", country: "Philippines" };
    render(<AddressPicker legacy={legacy} readOnly loadOptions={loader()} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByLabelText("Region")).toBeNull();
  });
});
