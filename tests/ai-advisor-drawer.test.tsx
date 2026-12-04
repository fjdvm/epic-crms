// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => {
    const props: Record<string, unknown> = { ...rest };
    delete props.prefetch;
    return <a href={href} {...props}>{children}</a>;
  },
}));

import { CopilotDrawer } from "@/features/ai-insights/advisor/drawer";
import { safeHref } from "@/features/ai-insights/advisor/links";

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
function streamed(...chunks: string[]) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({ start(c) { for (const chunk of chunks) c.enqueue(encoder.encode(chunk)); c.close(); } });
  return Promise.resolve(new Response(body, { status: 200, headers: { "x-advisor-left": "39" } }));
}
const open = () => {
  render(<CopilotDrawer permittedPages={["/dashboard", "/orders", "/customer-profiles"]} initialLeft={40} />);
  fireEvent.click(screen.getByRole("button", { name: "Copilot" }));
};

describe("safeHref", () => {
  it("keeps only links to CREOMS pages the person may open", () => {
    expect(safeHref("https://evil.com", ["/orders"])).toBeNull();
    expect(safeHref("//evil.com", ["/orders"])).toBeNull();
    expect(safeHref("javascript:alert(1)", ["/orders"])).toBeNull();
    expect(safeHref("/management/approvals", ["/orders"])).toBeNull();
    expect(safeHref("/ordersx", ["/orders"])).toBeNull();
    expect(safeHref("/orders/12", ["/orders"])).toBe("/orders/12");
    expect(safeHref("/orders?status=confirmed", ["/orders"])).toBe("/orders?status=confirmed");
    expect(safeHref("/orders", ["/orders"])).toBe("/orders");
    expect(safeHref("/orders/../management/approvals", ["/orders"])).toBeNull();
    expect(safeHref("/orders/%2e%2e/management", ["/orders"])).toBeNull();
    expect(safeHref("/orders/./12", ["/orders"])).toBeNull();
  });
});

describe("Copilot", () => {
  it("is a floating circle that opens a drawer titled Copilot and hides while open", () => {
    render(<CopilotDrawer permittedPages={["/dashboard"]} initialLeft={40} />);
    const button = screen.getByRole("button", { name: "Copilot" });
    expect(button.className).toMatch(/fixed/);
    expect(button.className).toMatch(/rounded-full/);
    expect(button.className).toMatch(/bottom-6 right-6/);
    fireEvent.click(button);
    expect(screen.getByRole("dialog", { name: "Copilot" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copilot" })).toBeNull();
  });

  it("shows the question and Thinking… at once, before the answer arrives", async () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Best product right now" }));
    expect(screen.getByText("Best product right now", { selector: "[data-turn=user] *, [data-turn=user]" })).toBeTruthy();
    expect(screen.getByText("Thinking…")).toBeTruthy();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/dashboard/ai-insights/advisor");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ messages: [{ role: "user", text: "Best product right now" }] });
  });

  it("streams the answer in and updates the questions left", async () => {
    fetchMock.mockReturnValue(streamed("Best ", "seller: Ube Jam. [Open Order #12](/orders/12) [Approve](/management/approvals)"));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Best product right now" }));
    await waitFor(() => expect(screen.getByText(/Best seller: Ube Jam\./)).toBeTruthy());
    expect(screen.queryByText("Thinking…")).toBeNull();
    expect(screen.getByRole("link", { name: "Open Order #12" }).getAttribute("href")).toBe("/orders/12");
    expect(screen.queryByRole("link", { name: "Approve" })).toBeNull();
    expect(screen.getByText("Approve")).toBeTruthy();
    expect(screen.getByText("39 questions left today")).toBeTruthy();
  });

  it("closes from an X in the drawer's top-left corner, with no Close button below", async () => {
    open();
    const dialog = screen.getByRole("dialog", { name: "Copilot" });
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    const x = screen.getByRole("button", { name: "Close copilot" });
    const title = screen.getByRole("heading", { name: "Copilot" });
    expect(x.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dialog.contains(x)).toBe(true);
    fireEvent.click(x);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Copilot" })).toBeNull());
    expect(screen.getByRole("button", { name: "Copilot" })).toBeTruthy();
  });

  it("draws a Markdown table as a real table, and never loads images", async () => {
    fetchMock.mockReturnValue(streamed(
      "**Top products (last 30 days)**\n\n",
      "| Product | Units sold | Revenue |\n|---|---:|---:|\n",
      "| **Ube Jam with Tidbits** | 91 | ₱29,589 |\n| Ube Halaya Smooth | 66 | ₱20,394 |\n\n",
      "• Restock Ube Jam with Tidbits\n\n![x](https://evil.example/img.png)",
    ));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Best product right now" }));
    const table = await screen.findByRole("table");
    expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Product", "Units sold", "Revenue"]);
    expect(screen.getAllByRole("cell").map((c) => c.textContent)).toEqual(["Ube Jam with Tidbits", "91", "₱29,589", "Ube Halaya Smooth", "66", "₱20,394"]);
    expect(table.textContent).not.toContain("|");
    expect(screen.getByRole("cell", { name: "91" }).className).toContain("text-right");
    expect(screen.getByRole("cell", { name: "Ube Halaya Smooth" }).className).not.toContain("text-right");
    expect(screen.queryByText(/\|---/)).toBeNull();
    expect(screen.getByRole("listitem").textContent).toBe("Restock Ube Jam with Tidbits");
    expect(document.querySelector("img")).toBeNull();
  });

  it("keeps the question and offers Retry when the AI is unavailable", async () => {
    fetchMock.mockReturnValueOnce(json(503, { ok: false, reason: "The AI couldn't answer just now. Try again." }));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Stock running low" }));
    await waitFor(() => expect(screen.getByText("The AI couldn't answer just now. Try again.")).toBeTruthy());
    expect(screen.queryByText("Thinking…")).toBeNull();
    expect(screen.getByText("Stock running low", { selector: "[data-turn=user] *, [data-turn=user]" })).toBeTruthy();
    fetchMock.mockReturnValueOnce(streamed("Ube Jam 250 g is low."));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByText("Ube Jam 250 g is low.")).toBeTruthy());
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).messages).toEqual([{ role: "user", text: "Stock running low" }]);
  });

  it("shows a network failure in plain words", async () => {
    fetchMock.mockReturnValueOnce(Promise.reject(new TypeError("Failed to fetch")));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Late orders" }));
    await waitFor(() => expect(screen.getByText("Couldn't reach CREOMS. Check your connection and try again.")).toBeTruthy());
  });

  it("stops asking once today's questions are used up", async () => {
    fetchMock.mockReturnValueOnce(json(429, { ok: false, reason: "You've used today's 40 questions. They reset at midnight." }));
    open();
    fireEvent.change(screen.getByRole("textbox", { name: "Ask a question" }), { target: { value: "How are we doing?" } });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Ask a question" }), { key: "Enter" });
    await waitFor(() => expect(screen.getByText("You've used today's 40 questions. They reset at midnight.")).toBeTruthy());
    expect((screen.getByRole("textbox", { name: "Ask a question" }) as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.getByText("0 questions left today")).toBeTruthy();
  });

  it("checks the real count after an answer, so a cut-off answer that was given back shows", async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === "POST" ? streamed("Ube\n\n_The answer was cut off. Try again._") : json(200, { left: 40 }));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Best product right now" }));
    await waitFor(() => expect(screen.getByText("40 questions left today")).toBeTruthy());
    expect(fetchMock.mock.calls.at(-1)).toEqual(["/api/dashboard/ai-insights/advisor", expect.objectContaining({ method: "GET" })]);
  });

  it("starts over with New chat", async () => {
    fetchMock.mockReturnValue(streamed("Answer."));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Best product right now" }));
    await waitFor(() => expect(screen.getByText("Answer.")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(screen.queryByText("Answer.")).toBeNull();
    expect(screen.getByRole("button", { name: "Best product right now" })).toBeTruthy();
  });
});
