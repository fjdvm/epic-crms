// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { approveVerification, declineVerification, loadVerificationPhoto, readIdNow } from "@/features/senior-pwd/actions";
import { SeniorPwdCheckDetail } from "@/features/senior-pwd/check-detail";
import { readIdPhoto } from "@/features/senior-pwd/read-id-photo";
import { formatRemaining } from "@/features/senior-pwd/shared";
import type { Verification } from "@/features/senior-pwd/verifications";
import type { IdReadState } from "@/features/senior-pwd/id-read-types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/senior-pwd/actions", () => ({
  approveVerification: vi.fn(), declineVerification: vi.fn(), overrideVerification: vi.fn(),
  revokeVerification: vi.fn(), loadVerificationPhoto: vi.fn(), readIdNow: vi.fn(async () => null),
}));
vi.mock("@/features/senior-pwd/read-id-photo", () => ({ readIdPhoto: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const NOW = "2026-11-17T01:00:00Z";
const v = (o: Partial<Verification> = {}): Verification => ({
  id: 1, customerId: "c1", customerName: "Maria Santos", customerEmailHint: "maria.@...", orderId: 1058, idType: "senior",
  status: "pending", submittedAt: new Date("2026-11-10T00:40:00Z"), photoFileId: "f", photoBackFileId: null,
  photoExpiresAt: new Date("2026-11-17T00:40:00Z"), decidedByName: null, decidedAt: null, declineReason: null, expiresOn: null, ...o,
});

describe("how long the photo has left", () => {
  const at = new Date("2026-11-17T00:00:00Z");
  it.each([[167 * 3_600_000, "6 days 23 h"], [5 * 3_600_000 + 60_000, "5 h"], [48 * 3_600_000, "2 days"], [600_000, "under 1 h"], [-1000, "under 1 h"]])(
    "%i ms is %s", (ms, text) => expect(formatRemaining(new Date(at.getTime() + ms), at)).toBe(text),
  );
});

describe("the Senior/PWD check screen", () => {
  // Approve and decline are a Manager's, so the screen is shown as a Manager unless a test says otherwise.
  const detail = (verification = v(), props: { readOnly?: boolean; role?: "staff" | "manager" | null; idRead?: IdReadState } = {}) =>
    render(<SeniorPwdCheckDetail verification={verification} idRead={props.idRead} now={NOW} readOnly={props.readOnly ?? false} role={props.role === undefined ? "manager" : props.role} />);
  const approveButton = () => screen.getAllByRole("button", { name: "Approve" }).at(-1) as HTMLButtonElement;
  const READ = "SANTOS, MARIA L.\nID No. SC-123456\nValid until 15 Mar 2031";
  const photo = () => vi.mocked(loadVerificationPhoto).mockResolvedValue({ ok: true, url: "https://files.test/photo.png", backUrl: null });

  it("starts the expiry from the date the Customer typed when the photo shows none, and says when they differ", async () => {
    photo();
    vi.mocked(readIdPhoto).mockResolvedValue("SANTOS, MARIA L.");
    detail(v({ expiryDeclared: "2032-06-01" }));
    await waitFor(() => expect((screen.getByLabelText("Full name") as HTMLInputElement).value).toBe("SANTOS, MARIA L."));
    expect((screen.getByLabelText("Valid until") as HTMLInputElement).value).toBe("2032-06-01");
    expect(screen.getByText(/the Customer says valid until 2032-06-01/)).toBeTruthy();
    // Nothing is applied until the Manager confirms it.
    expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Valid until"), { target: { value: "2031-03-15" } });
    expect(screen.getByText(/Differs from the date the Customer typed \(2032-06-01\)/)).toBeTruthy();
  });

  it("pre-fills name and expiry, applies nothing until each is confirmed, then approves", async () => {
    photo();
    vi.mocked(readIdPhoto).mockResolvedValue(READ);
    vi.mocked(approveVerification).mockResolvedValue({ ok: true, status: "approved", photoRemoved: true });
    detail();
    expect(screen.getByRole("heading", { name: "Review ID · Maria Santos" })).toBeTruthy();
    expect(screen.getByText(/holds order BR-1058/)).toBeTruthy();
    await screen.findByAltText("ID photo of Maria Santos");
    await waitFor(() => expect((screen.getByLabelText("Full name") as HTMLInputElement).value).toBe("SANTOS, MARIA L."));
    expect((screen.getByLabelText("Valid until") as HTMLInputElement).value).toBe("2031-03-15");
    // The ID number is never read into a field: it is shown only on the photo and not stored.
    expect((screen.getByLabelText("ID number") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("ID number") as HTMLInputElement).value).toBe("");
    expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Confirm name" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm expiry" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    fireEvent.click(approveButton());
    await waitFor(() => expect(approveVerification).toHaveBeenCalledWith(1, "2031-03-15"));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it("makes Staff confirm a field again after typing over it", async () => {
    photo();
    vi.mocked(readIdPhoto).mockResolvedValue(READ);
    detail();
    await waitFor(() => expect((screen.getByLabelText("Valid until") as HTMLInputElement).value).toBe("2031-03-15"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm name" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm expiry" }));
    fireEvent.change(screen.getByLabelText("Valid until"), { target: { value: "2032-01-01" } });
    expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Confirm expiry" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps working by hand when the reading fails", async () => {
    photo();
    vi.mocked(readIdPhoto).mockRejectedValue(new Error("no wasm"));
    detail();
    expect(await screen.findByText(/could not be read/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Santos, Maria" } });
    fireEvent.change(screen.getByLabelText("Valid until"), { target: { value: "2031-03-15" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm name" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm expiry" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("stops approval when the confirmed name does not match the account", async () => {
    photo();
    vi.mocked(readIdPhoto).mockResolvedValue("RAMOS, LITO M.\nValid until 15 Mar 2031");
    detail();
    await waitFor(() => expect((screen.getByLabelText("Full name") as HTMLInputElement).value).toBe("RAMOS, LITO M."));
    fireEvent.click(screen.getByRole("button", { name: "Confirm name" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm expiry" }));
    expect((await screen.findByRole("alert")).textContent).toContain("does not match");
    expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("is not optimistic: a refusal is told in plain words", async () => {
    photo();
    vi.mocked(readIdPhoto).mockResolvedValue(READ);
    vi.mocked(declineVerification).mockResolvedValue({ ok: false, reason: "This verification already changed; refresh it before trying again." });
    detail();
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    fireEvent.change(await screen.findByLabelText(/Reason/), { target: { value: "Blurry" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Decline" }).at(-1)!);
    expect(await screen.findByText("Declining…")).toBeTruthy();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("already changed")));
  });

  it("says why when the photo is gone", async () => {
    vi.mocked(loadVerificationPhoto).mockResolvedValue({ ok: false, reason: "The ID photo has been removed." });
    detail();
    expect((await screen.findByRole("alert")).textContent).toContain("removed");
  });

  it("lets Staff check the ID but shows Request approval instead of Approve and Decline", async () => {
    photo();
    vi.mocked(readIdPhoto).mockResolvedValue(READ);
    detail(v(), { role: "staff" });
    expect(await screen.findByText(/Request approval/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Decline" })).toBeNull();
    expect(screen.getByRole("button", { name: "Confirm name" })).toBeTruthy();
  });

  it("shows what the ID reader flagged, in plain words, without any ID number", () => {
    photo();
    vi.mocked(readIdPhoto).mockReturnValue(new Promise(() => {}));
    detail(v(), { idRead: { verificationId: 1, status: "read", model: "gemini", flags: ["name-mismatch", "possible-edit"], findings: {
      name: "SANTOS, JOSE", nameMatches: false, expiresOn: "2031-03-15", idKind: "senior", editNote: "Name looks pasted over", reusedPhotoVerificationIds: [],
    } } });
    const panel = screen.getByRole("region", { name: "AI check" });
    expect(within(panel).getByText("2 to check")).toBeTruthy();
    expect(within(panel).getByText("The name on the ID does not match the account.")).toBeTruthy();
    expect(within(panel).getByText("The photo may have been edited.")).toBeTruthy();
    expect(within(panel).getByText(/Name looks pasted over/)).toBeTruthy();
    expect(within(panel).getByText(/a Manager decides/)).toBeTruthy();
  });

  it("says the reader is still working, or that nothing was flagged", () => {
    photo();
    vi.mocked(readIdPhoto).mockReturnValue(new Promise(() => {}));
    const { unmount } = detail(v(), { idRead: { status: "reading" } });
    expect(screen.getByText(/Reading the photo… The message appears here/)).toBeTruthy();
    unmount();
    detail(v(), { idRead: { verificationId: 1, status: "read", model: "gemini", flags: [], findings: {
      name: "SANTOS, MARIA L.", nameMatches: true, expiresOn: "2031-03-15", idKind: "senior", editNote: null, reusedPhotoVerificationIds: [],
    } } });
    expect(screen.getByText("Nothing flagged")).toBeTruthy();
  });

  it("shows the AI's message with the sparkle, and fills the fields from what it read", async () => {
    photo();
    detail(v({ idNumberRead: "matched" }), { idRead: { verificationId: 1, status: "read", model: "gemini", flags: [], findings: {
      name: "SANTOS, MARIA L.", nameMatches: true, expiresOn: "2031-03-15", idKind: "senior", editNote: null, reusedPhotoVerificationIds: [],
      summary: "A clear Senior Citizen ID, complete and readable.",
    } } });
    const panel = screen.getByRole("region", { name: "AI check" });
    expect(within(panel).getByText("A clear Senior Citizen ID, complete and readable.")).toBeTruthy();
    expect(panel.querySelector("svg.lucide-sparkles")).toBeTruthy();
    expect(within(panel).getByText(/matches the account/)).toBeTruthy();
    expect(within(panel).getByText("Matches the number the Customer typed")).toBeTruthy();
    expect((screen.getByLabelText("Full name") as HTMLInputElement).value).toBe("SANTOS, MARIA L.");
    expect((screen.getByLabelText("Valid until") as HTMLInputElement).value).toBe("2031-03-15");
    // The AI check already read it, so the browser does not read the photo again, and nothing is asked of the server.
    await screen.findByAltText("ID photo of Maria Santos");
    expect(readIdPhoto).not.toHaveBeenCalled();
    expect(readIdNow).not.toHaveBeenCalled();
  });

  it("reads a waiting check once when it was not read before it was opened", async () => {
    photo();
    vi.mocked(readIdPhoto).mockReturnValue(new Promise(() => {}));
    vi.mocked(readIdNow).mockResolvedValueOnce({ verificationId: 1, status: "read", model: "gemini", flags: ["type-mismatch"], findings: {
      name: "SANTOS, MARIA L.", nameMatches: true, expiresOn: "2031-03-15", idKind: "pwd", editNote: null, reusedPhotoVerificationIds: [7], summary: null,
    } });
    detail(v());
    const panel = screen.getByRole("region", { name: "AI check" });
    await within(panel).findByText("This looks like a PWD ID for SANTOS, MARIA L., valid until 2031-03-15.");
    expect(readIdNow).toHaveBeenCalledTimes(1);
    expect(within(panel).getByText("The ID looks like a different type than the Customer chose.")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "check 7" }).getAttribute("href")).toBe("/customer-profiles/senior-pwd/7");
    await waitFor(() => expect((screen.getByLabelText("Valid until") as HTMLInputElement).value).toBe("2031-03-15"));
  });

  it("shows the name the ID was verified under once approved", () => {
    detail(v({ status: "approved", expiresOn: "2031-03-15", decidedByName: "Mario", photoFileId: null, verifiedName: "Maria Santos" }));
    expect(screen.getByText("Verified as")).toBeTruthy();
  });

  it("gives a read-only viewer no buttons and the Read-only badge", async () => {
    photo();
    vi.mocked(readIdPhoto).mockResolvedValue(READ);
    detail(v(), { readOnly: true, role: null });
    await screen.findByAltText("ID photo of Maria Santos");
    expect(screen.getByText("Read-only")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Decline" })).toBeNull();
  });

  describe("an ID already decided", () => {
    const declined = v({ status: "declined", declineReason: "Blurry", decidedByName: "Ana", decidedAt: new Date("2026-11-11T00:00:00Z"), photoFileId: null });
    it("never asks for the photo and shows the decision", () => {
      detail(declined);
      expect(loadVerificationPhoto).not.toHaveBeenCalled();
      expect(screen.getByText("Blurry")).toBeTruthy();
      expect(screen.getByText("Ana")).toBeTruthy();
      expect(screen.getByText(/photo was deleted/i)).toBeTruthy();
    });
    it("gives each role its own button", () => {
      const staff = detail(declined, { role: "staff" });
      expect(screen.getByText("Request approval")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Override" })).toBeNull();
      staff.unmount();
      const manager = detail(declined, { role: "manager" });
      expect(screen.getByRole("button", { name: "Override" })).toBeTruthy();
      manager.unmount();
      detail(declined, { readOnly: true, role: null });
      // Only the Back navigation (a link) is left; no decision button.
      expect(screen.queryAllByRole("button")).toEqual([]);
      expect(screen.getByRole("link", { name: "Back to Approvals" })).toBeTruthy();
    });
    it("lets a Manager revoke an approved ID", () => {
      detail(v({ status: "approved", expiresOn: "2031-03-15", decidedByName: "Ana", photoFileId: null }), { role: "manager" });
      expect(screen.getByRole("button", { name: "Revoke" })).toBeTruthy();
    });
  });
});

describe("an ID number already used by another account", () => {
  const holder = { verificationId: 9, customerName: "Lito Ramos", customerEmailHint: "lito.r@...", status: "revoked" as const };

  it("tells the reviewer who else used it and links to that check", () => {
    vi.mocked(loadVerificationPhoto).mockResolvedValue({ ok: false, reason: "n/a" } as never);
    render(<SeniorPwdCheckDetail verification={v({ sameIdAs: holder })} now={NOW} readOnly={false} role="staff" />);
    const panel = screen.getByRole("region", { name: "AI check" });
    expect(within(panel).getByText("1 to check")).toBeTruthy();
    const alert = within(panel).getByRole("alert", { name: "" });
    expect(alert.textContent).toContain("This ID number is already used by another account.");
    expect(alert.textContent).toContain("Lito Ramos (lito.r@...) · Revoked");
    expect(within(alert).getByRole("link", { name: "Open their check" }).getAttribute("href")).toBe("/customer-profiles/senior-pwd/9");
  });
});
