// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { NewTicketActions } from "@/features/tickets/new-ticket-dialog";
import { NewTicketDialog } from "@/features/tickets/new-ticket-dialog";

import { selectOption } from "./select-option";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/features/tickets/actions", () => ({
  findCustomers: vi.fn(),
  findCustomerOrders: vi.fn(),
  openNewTicket: vi.fn(),
}));
vi.mock("@/features/files/client", () => ({ uploadFile: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const mark = { id: "c2", name: "Mark Tan", email: "mark@example.com" };

function setup(overrides: Partial<NewTicketActions> = {}) {
  const actions: NewTicketActions = {
    findCustomers: vi.fn(async () => [mark]),
    findCustomerOrders: vi.fn(async () => [
      { id: 1033, status: "delivered", createdAt: new Date("2026-10-15T04:00:00Z") },
    ]),
    openNewTicket: vi.fn(async () => ({ ok: true as const, id: 209, emailed: true })),
    uploadImage: vi.fn(async (file: File) => ({ ok: true as const, reference: "ready-ref", filename: file.name, contentType: "image/png" as const, size: file.size })),
    ...overrides,
  };
  render(<NewTicketDialog actions={actions} />);
  fireEvent.click(screen.getByRole("button", { name: "New ticket" }));

  return actions;
}

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

/** Types into the Customer combobox's search, opening it first. */
function search(text: string) {
  const trigger = screen.getByLabelText(/Customer/);
  if (trigger.getAttribute("aria-expanded") !== "true") fireEvent.click(trigger);
  fireEvent.change(screen.getByPlaceholderText("Name or email"), { target: { value: text } });
}

async function chooseMark() {
  search("mark");
  fireEvent.click(await screen.findByRole("option", { name: /Mark Tan/ }));
}

/** The Linked order choices, read by opening the Select and closing it again. */
function orderChoices() {
  fireEvent.keyDown(screen.getByLabelText("Linked order"), { key: "Enter" });
  const names = screen.getAllByRole("option").map((o) => o.textContent ?? "");
  fireEvent.keyDown(screen.getAllByRole("option")[0], { key: "Escape" });
  return names;
}

describe("the New ticket dialog as designed", () => {
  it("has the Figma fields, minus Channel and Assign to", () => {
    setup();

    expect(screen.getByRole("heading", { name: "New ticket" })).toBeTruthy();
    for (const label of [/Subject/, /Customer/, "Linked order", "Description"]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Low", "Normal", "High", "Urgent"]);
    expect(screen.getByText("JPG or PNG, up to 5 MB each")).toBeTruthy();
    expect(screen.queryByText("Channel")).toBeNull();
    expect(screen.queryByText("Assign to")).toBeNull();
    expect(screen.getByRole("button", { name: "Create ticket" })).toBeTruthy();
  });

  it("defaults the Priority to Normal", () => {
    setup();

    expect(screen.getByRole("radio", { name: "Normal" }).getAttribute("aria-checked")).toBe("true");
  });
});

describe("choosing a Customer and a Linked order", () => {
  it("lists only the chosen Customer's Orders, and none before one is chosen", async () => {
    const actions = setup();

    expect((screen.getByLabelText("Linked order") as HTMLButtonElement).disabled).toBe(true);
    await chooseMark();

    await waitFor(() => expect(orderChoices()).toContainEqual(expect.stringMatching(/#1033 · Delivered 15 Oct/)));
    expect(actions.findCustomerOrders).toHaveBeenCalledWith("c2", expect.anything());
    expect((screen.getByLabelText("Linked order") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByLabelText(/Customer/).textContent).toContain("Mark Tan");
  });

  it("drops the Orders again when another Customer is chosen", async () => {
    const maria = { id: "c1", name: "Maria Santos", email: "maria@example.com" };
    setup({
      findCustomers: vi.fn(async (term: string) => (term === "maria" ? [maria] : [mark])),
      findCustomerOrders: vi.fn(async (id: string) => (id === "c2" ? [{ id: 1033, status: "delivered", createdAt: new Date("2026-10-15T04:00:00Z") }] : [])),
    });
    await chooseMark();
    await waitFor(() => expect(orderChoices()).toContainEqual(expect.stringMatching(/#1033/)));

    search("maria");
    fireEvent.click(await screen.findByRole("option", { name: /Maria Santos/ }));

    await waitFor(() => expect(orderChoices()).toEqual(["None yet"]));
  });

  it("keeps the chosen Customer while a new search is only typed", async () => {
    setup();
    await chooseMark();
    search("mar");
    fireEvent.keyDown(screen.getByPlaceholderText("Name or email"), { key: "Escape" });

    expect(screen.getByLabelText(/Customer/).textContent).toContain("Mark Tan");
  });
});

describe("creating the Ticket", () => {
  it("sends the form, then goes to the new Ticket", async () => {
    const actions = setup();
    type(/Subject/, "Halaya tub lid cracked");
    await chooseMark();
    await waitFor(() => expect(orderChoices()).toContainEqual(expect.stringMatching(/#1033/)));
    selectOption("Linked order", /#1033/);
    fireEvent.click(screen.getByRole("radio", { name: "High" }));
    type("Description", "Customer called.");
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/tickets/209"));
    const form = vi.mocked(actions.openNewTicket).mock.calls[0][0];
    expect(Object.fromEntries(form)).toEqual({
      subject: "Halaya tub lid cracked",
      customerId: "c2",
      orderId: "1033",
      priority: "high",
      category: "Order Issue",
      description: "Customer called.",
    });
    expect(toast.success).toHaveBeenCalled();
  });

  it("limits the subject and description, and counts what is typed", () => {
    setup();
    const subject = screen.getByLabelText(/Subject/);
    const description = screen.getByLabelText("Description");
    expect(subject.getAttribute("maxLength")).toBe("200");
    expect(description.getAttribute("maxLength")).toBe("5000");
    expect(screen.getByText("0/200")).toBeTruthy();
    expect(screen.getByText("0/5,000")).toBeTruthy();
    type(/Subject/, "Lid cracked");
    type("Description", "Customer called.");
    expect(screen.getByText("11/200")).toBeTruthy();
    expect(screen.getByText("16/5,000")).toBeTruthy();
  });

  it("sends the Category Staff picked, and Other when there is no Order and none was picked", async () => {
    const actions = setup();
    type(/Subject/, "Late reply");
    await chooseMark();
    type("Description", "Customer called.");
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));
    await waitFor(() => expect(actions.openNewTicket).toHaveBeenCalledTimes(1));
    expect(vi.mocked(actions.openNewTicket).mock.calls[0][0].get("category")).toBe("Other");
  });

  it("sends a Category chosen from the list", async () => {
    const actions = setup();
    type(/Subject/, "Paid twice");
    await chooseMark();
    selectOption("Category", "Payment Issue");
    type("Description", "Customer called.");
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));
    await waitFor(() => expect(actions.openNewTicket).toHaveBeenCalledTimes(1));
    expect(vi.mocked(actions.openNewTicket).mock.calls[0][0].get("category")).toBe("Payment Issue");
  });

  it("will not send without a Customer chosen from the results", async () => {
    const actions = setup();
    type(/Subject/, "Something");
    search("Mark Tan");
    fireEvent.keyDown(screen.getByPlaceholderText("Name or email"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));

    expect(actions.openNewTicket).not.toHaveBeenCalled();
    // Shown under the Customer field, tied to it for screen readers, not as a toast.
    const message = screen.getByText("Choose a Customer from the search results.");
    expect(message.getAttribute("role")).toBe("alert");
    expect(document.querySelector(`[aria-describedby="${message.id}"]`)?.getAttribute("aria-invalid")).toBe("true");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("will not send without a description, which is marked required", async () => {
    const actions = setup();
    type(/Subject/, "Something");
    await chooseMark();
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));

    expect(actions.openNewTicket).not.toHaveBeenCalled();
    const description = screen.getByLabelText("Description");
    expect(description.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(description.getAttribute("aria-describedby")!)?.textContent).toBe("Write a description, so the Customer has something to read.");
    // Typing in the field clears its message.
    fireEvent.change(description, { target: { value: "It leaked" } });
    expect(screen.queryByText("Write a description, so the Customer has something to read.")).toBeNull();
    expect(description.getAttribute("aria-required")).toBe("true");
    expect(screen.getByText("Description").className).toContain("after:content-['*']");
  });

  it("says why when the Ticket is refused and stays open", async () => {
    setup({ openNewTicket: vi.fn(async () => ({ ok: false as const, reason: "order-not-theirs" as const })) });
    type(/Subject/, "Something");
    type(/Description/, "Customer called.");
    await chooseMark();
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That Order does not belong to this Customer."));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "New ticket" })).toBeTruthy();
  });

  it("shows a server refusal about one field under that field and stays open", async () => {
    setup({ openNewTicket: vi.fn(async () => ({ ok: false as const, reason: "subject-too-long" as const })) });
    type(/Subject/, "Something");
    type(/Description/, "Customer called.");
    await chooseMark();
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));

    const subject = screen.getByLabelText(/Subject/);
    await waitFor(() => expect(subject.getAttribute("aria-invalid")).toBe("true"));
    expect(document.getElementById(subject.getAttribute("aria-describedby")!)?.textContent).toBe("Keep the subject to 200 characters or fewer.");
    expect(toast.error).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("refuses an overlong subject before it travels", () => {
    const actions = setup();
    type(/Subject/, "s".repeat(201));
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));
    expect(actions.openNewTicket).not.toHaveBeenCalled();
    expect(screen.getByText("Keep the subject to 200 characters or fewer.")).toBeTruthy();
  });

  it("refuses a file that is not a JPG or PNG before it travels", () => {
    setup();
    const file = new File(["%PDF"], "x.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Attach an image"), { target: { files: [file] } });

    expect(toast.error).toHaveBeenCalledWith("Only JPG or PNG images can be attached.");
  });

  it("stores a picked image first and sends only its reference with the Ticket", async () => {
    const actions = setup();
    type(/Subject/, "Something");
    type(/Description/, "Customer called.");
    await chooseMark();
    const file = new File([new Uint8Array([1, 2, 3])], "lid.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("Attach an image"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));

    await waitFor(() => expect(actions.openNewTicket).toHaveBeenCalled());
    expect(actions.uploadImage).toHaveBeenCalledWith(file);
    const form = vi.mocked(actions.openNewTicket).mock.calls[0][0];
    expect(form.get("attachment")).toBe("ready-ref");
    expect(form.get("image")).toBeNull();
  });

  it("keeps the dialog open and says why when the image cannot be stored", async () => {
    const actions = setup({ uploadImage: vi.fn(async () => ({ ok: false as const, reason: "File storage is busy right now. Wait a minute and try again." })) });
    type(/Subject/, "Something");
    type(/Description/, "Customer called.");
    await chooseMark();
    fireEvent.change(screen.getByLabelText("Attach an image"), { target: { files: [new File([new Uint8Array([1])], "lid.png", { type: "image/png" })] } });
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("File storage is busy right now. Wait a minute and try again."));
    expect(actions.openNewTicket).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Create ticket" })).toBeTruthy();
  });
});


describe("New ticket responsiveness", () => {
  it("starts a fresh search within 100 ms of typing", async () => {
    const actions = setup();
    search("mark");
    await waitFor(() => expect(actions.findCustomers).toHaveBeenCalledWith("mark", expect.anything()), { timeout: 100 });
  });

  it("never restores a previous Customer's Orders after another Customer is chosen", async () => {
    type Orders = Awaited<ReturnType<NewTicketActions["findCustomerOrders"]>>;
    const maria = { id: "c1", name: "Maria Santos", email: "maria@example.com" };
    let finishMark!: (orders: Orders) => void;
    setup({
      findCustomers: vi.fn(async (term: string) => (term === "maria" ? [maria] : [mark])),
      findCustomerOrders: vi.fn((id: string) => id === "c2"
        ? new Promise<Orders>((resolve) => { finishMark = resolve; })
        : Promise.resolve([])),
    });
    await chooseMark();
    search("maria");
    fireEvent.click(await screen.findByRole("option", { name: /Maria Santos/ }));
    await act(async () => finishMark([{ id: 999, status: "delivered", createdAt: new Date() }]));

    expect(orderChoices().some((name) => name.includes("#999"))).toBe(false);
  });
});


describe("lookup caching and pending saves", () => {
  it("shows a repeated exact search immediately without another request", async () => {
    const actions = setup();
    await chooseMark();
    await waitFor(() => expect(orderChoices()).toContainEqual(expect.stringMatching(/#1033/)));
    search("mark");
    expect(screen.getByRole("option", { name: /Mark Tan/ })).toBeTruthy();
    expect(actions.findCustomers).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("option", { name: /Mark Tan/ }));
    expect(orderChoices()).toContainEqual(expect.stringMatching(/#1033/));
    expect(actions.findCustomerOrders).toHaveBeenCalledTimes(1);
  });

  it("clears old results and ignores a slower obsolete search", async () => {
    let finish!: (customers: typeof mark[]) => void;
    const maria = { id: "c1", name: "Maria Santos", email: "maria@example.com" };
    setup({ findCustomers: vi.fn((term) => term === "mark"
      ? new Promise<typeof mark[]>((resolve) => { finish = resolve; })
      : Promise.resolve([maria])) });
    search("mark");
    expect(screen.getByRole("status").textContent).toContain("Searching");
    search("maria");
    await screen.findByRole("option", { name: /Maria Santos/ });
    await act(async () => finish([mark]));
    expect(screen.queryByRole("option", { name: /Mark Tan/ })).toBeNull();
    expect(screen.getByRole("option", { name: /Maria Santos/ })).toBeTruthy();
  });

  it("acknowledges a save immediately and prevents duplicate requests", async () => {
    let finish!: (result: { ok: true; id: number; emailed: null }) => void;
    const actions = setup({ openNewTicket: vi.fn(() => new Promise<{ ok: true; id: number; emailed: null }>((resolve) => { finish = resolve; })) });
    type(/Subject/, "Cracked lid");
    type(/Description/, "Customer called.");
    await chooseMark();
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));
    const saving = screen.getByRole("button", { name: "Creating ticket…" });
    expect((saving as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(saving);
    expect(actions.openNewTicket).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    await act(async () => finish({ ok: true, id: 210, emailed: null }));
    expect(push).toHaveBeenCalledWith("/tickets/210");
    expect(toast.success).toHaveBeenCalledWith("TKT-210 opened.");
  });

  it("preserves the form and allows retry after a network failure", async () => {
    setup({ openNewTicket: vi.fn().mockRejectedValue(new Error("offline")) });
    type(/Subject/, "Cracked lid");
    type(/Description/, "Customer called.");
    await chooseMark();
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("could not open")));
    expect((screen.getByLabelText(/Subject/) as HTMLInputElement).value).toBe("Cracked lid");
    // The button reads "Creating ticket…" until the transition settles.
    expect((await screen.findByRole("button", { name: "Create ticket" }) as HTMLButtonElement).disabled).toBe(false);
  });
});


it("refreshes expired lookup results instead of keeping them indefinitely", async () => {
  const actions = setup();
  await chooseMark();
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now + 31_000);
  try {
    search("mark");
    expect(screen.queryByRole("option", { name: /Mark Tan/ })).toBeNull();
    await screen.findByRole("option", { name: /Mark Tan/ });
    expect(actions.findCustomers).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
  }
});
