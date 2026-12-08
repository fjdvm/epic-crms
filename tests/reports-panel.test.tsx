// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchPdf = vi.hoisted(() => vi.fn());
vi.mock("@/lib/loading-bar/store", () => ({ trackedFetch: fetchPdf }));

import { REPORTS } from "@/features/reports/catalog";
import { ReportsPanel } from "@/features/reports/reports-panel";

beforeEach(() => {
  vi.clearAllMocks();
  URL.createObjectURL = vi.fn(() => "blob:report");
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

const panel = () => render(<ReportsPanel reports={[...REPORTS]} today="2026-12-08" defaultFrom="2026-12-02" />);
const pdf = () => new Response(new Blob(["%PDF-"]), { headers: { "content-type": "application/pdf", "content-disposition": 'attachment; filename="orders.pdf"' } });

describe("Settings › Reports", () => {
  it("offers each report as its own download, Summary with AI insights and Tickets with Conversations", () => {
    panel();
    for (const label of ["Summary & AI insights", "Customers", "Orders", "Products", "Transactions", "Delivery", "Refund requests", "Tickets & Conversations", "Approvals"]) {
      expect(screen.getByRole("button", { name: `Download ${label}` })).toBeTruthy();
    }
  });

  it("downloads the clicked reports for the dates picked, each with its own spinner", async () => {
    let finish!: (r: Response) => void;
    fetchPdf.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; })).mockResolvedValue(pdf());
    panel();
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-11-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-11-30" } });
    fireEvent.click(screen.getByRole("button", { name: "Download Orders" }));
    expect(screen.getByRole("button", { name: "Preparing…" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Download Approvals" }));
    expect(fetchPdf).toHaveBeenCalledWith("/api/reports/orders?from=2026-11-01&to=2026-11-30");
    expect(fetchPdf).toHaveBeenCalledWith("/api/reports/approvals?from=2026-11-01&to=2026-11-30");
    finish(pdf());
    await waitFor(() => expect(screen.getByRole("button", { name: "Download Orders" })).toBeTruthy());
    expect(URL.createObjectURL).toHaveBeenCalled();
  });

  it("blocks bad dates before asking, and shows the server's refusal", async () => {
    panel();
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-08" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-01" } });
    expect(screen.getByRole("alert").textContent).toBe("From must be on or before To.");
    expect((screen.getByRole("button", { name: "Download Orders" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-08" } });
    fetchPdf.mockResolvedValue(new Response("Reports are for Managers.", { status: 403 }));
    fireEvent.click(screen.getByRole("button", { name: "Download Orders" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Reports are for Managers."));
  });
});
