// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { NumericInput } from "@/components/ui/numeric-input";
import { maskNumeric } from "@/lib/numeric-mask";

afterEach(cleanup);

describe("maskNumeric", () => {
  it.each([
    ["peso", "₱1,250.505abc", "1,250.50"],
    ["peso", "12.3.4", "12.34"],
    ["peso", "abc", ""],
    ["peso", "500", "500"],
    ["whole", "09-17 123 4567x", "09171234567"],
    ["whole", "12.5", "125"],
    ["whole", "eight", ""],
  ] as const)("%s %j becomes %j", (kind, raw, expected) => expect(maskNumeric(kind, raw)).toBe(expected));
});

function Field({ kind }: { kind: "peso" | "whole" | "digits" }) {
  const [value, setValue] = useState("");

  return <NumericInput aria-label="Amount" kind={kind} value={value} onChange={(e) => setValue(e.target.value)} />;
}

/** Whether the field refused a key, as the browser would see it. */
const refuses = (input: HTMLElement, key: string) => !fireEvent.keyDown(input, { key });

describe("NumericInput", () => {
  it("is a text field with a number keypad, so no browser can show letters it cannot clean", () => {
    render(<><Field kind="peso" /><NumericInput aria-label="Count" kind="whole" /></>);
    const peso = screen.getByLabelText("Amount") as HTMLInputElement;
    const count = screen.getByLabelText("Count") as HTMLInputElement;

    expect(peso.type).toBe("text");
    expect(peso.getAttribute("inputmode")).toBe("decimal");
    expect(count.type).toBe("text");
    expect(count.getAttribute("inputmode")).toBe("numeric");
  });

  it("refuses letters and symbols as they are typed, and a decimal point on a whole number", () => {
    render(<><Field kind="peso" /><NumericInput aria-label="Count" kind="whole" /></>);
    const peso = screen.getByLabelText("Amount");
    const count = screen.getByLabelText("Count");

    for (const key of ["f", "a", "e", "E", "+", "-", ",", " ", "₱"]) {
      expect(refuses(peso, key)).toBe(true);
      expect(refuses(count, key)).toBe(true);
    }
    expect(refuses(count, ".")).toBe(true);
    expect(refuses(peso, ".")).toBe(false);
    expect(refuses(peso, "7")).toBe(false);
    for (const key of ["Backspace", "ArrowLeft", "Tab"]) expect(refuses(peso, key)).toBe(false);
    // Ctrl/Cmd+V still pastes; the change handler cleans what arrives.
    expect(fireEvent.keyDown(peso, { key: "v", ctrlKey: true })).toBe(true);
  });

  it("allows only one decimal point on a peso amount", () => {
    render(<Field kind="peso" />);
    const input = screen.getByLabelText("Amount") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "12.5" } });
    expect(refuses(input, ".")).toBe(true);
  });

  it("drops letters that get in another way (autofill, IME, a browser that ignores keydown)", () => {
    render(<><Field kind="peso" /><Field kind="whole" /></>);
    const [peso, count] = screen.getAllByLabelText("Amount") as HTMLInputElement[];
    fireEvent.change(peso, { target: { value: "5000ffff" } });
    expect(peso.value).toBe("5000");
    fireEvent.change(count, { target: { value: "24h" } });
    expect(count.value).toBe("24");
  });

  it("keeps a peso amount to two decimals", () => {
    render(<Field kind="peso" />);
    const input = screen.getByLabelText("Amount") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "1000.999" } });
    expect(input.value).toBe("1000.99");
  });

  it("cleans a pasted amount, dropping the peso sign and commas", () => {
    render(<Field kind="peso" />);
    const input = screen.getByLabelText("Amount") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "₱1,250.505" } });
    expect(input.value).toBe("1250.50");
  });

  it("keeps account numbers as text, so leading zeros survive", () => {
    render(<Field kind="digits" />);
    const input = screen.getByLabelText("Amount") as HTMLInputElement;
    expect(input.type).toBe("text");
    expect(input.getAttribute("inputmode")).toBe("numeric");
    fireEvent.change(input, { target: { value: "0012ab-34" } });
    expect(input.value).toBe("001234");
  });
});

import { vi } from "vitest";
import { ServiceLevelsForm } from "@/features/management/service-levels-form";

vi.mock("@/features/management/settings-actions", () => ({ changeServiceLevels: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

describe("Commerce Settings number fields", () => {
  it("make the Service level hours a whole-number field", () => {
    render(<ServiceLevelsForm current={{ firstReplyHours: 4, resolveHours: 24 }} />);
    const input = screen.getByLabelText("First reply (hours)") as HTMLInputElement;
    expect(input.type).toBe("text");
    expect(refuses(input, ".")).toBe(true);
    expect(refuses(input, "e")).toBe(true);
    fireEvent.change(input, { target: { value: "8x5" } });
    expect(input.value).toBe("85");
    fireEvent.change(input, { target: { value: "85" } });
    expect(input.value).toBe("85");
  });
});

describe("Every number field goes through NumericInput", () => {
  it("leaves no type=\"number\" input in the app", async () => {
    const { execSync } = await import("node:child_process");
    const hits = execSync(`grep -rln 'type="number"' app features components || true`, { encoding: "utf8" }).trim();
    expect(hits).toBe("");
  });
});
