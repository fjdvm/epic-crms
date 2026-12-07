// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";

import { NO_REJECT_CHOICE, OTHER_REASON, RejectReason, rejectReasonText, type RejectChoice } from "@/features/returns/reject-reason";

afterEach(cleanup);

function Harness() {
  const [value, setValue] = useState<RejectChoice>(NO_REJECT_CHOICE);
  return <><RejectReason id="r1" value={value} onChange={setValue} /><output data-testid="sent">{rejectReasonText(value)}</output></>;
}

it("says under Other's words what the server would refuse, and sends nothing until it is fixed", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("radio", { name: OTHER_REASON }));
  const box = screen.getByLabelText(/What is the reason/);
  expect(box.getAttribute("aria-invalid")).toBeNull();

  fireEvent.change(box, { target: { value: "<b>No</b>" } });
  expect(document.getElementById(box.getAttribute("aria-describedby")!)?.textContent).toBe("Write the reason in plain text, without < or > or hidden characters.");
  expect(screen.getByTestId("sent").textContent).toBe("");

  fireEvent.change(box, { target: { value: "x".repeat(1001) } });
  expect(screen.getByText("Keep the reason to 1,000 characters or fewer.")).toBeTruthy();
  expect(screen.getByTestId("sent").textContent).toBe("");

  fireEvent.change(box, { target: { value: "  The seal was opened at home.  " } });
  expect(box.getAttribute("aria-invalid")).toBeNull();
  expect(screen.getByTestId("sent").textContent).toBe("The seal was opened at home.");
});

it("sends a listed reason as it reads", () => {
  expect(rejectReasonText({ choice: "It was requested after the 24-hour window", other: "" })).toBe("It was requested after the 24-hour window");
});
