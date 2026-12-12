// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Conversation } from "@/features/tickets/conversation";
import type { ConnectLive, LiveEvent } from "@/features/tickets/live";
import type { TicketMessage } from "@/features/tickets/ticket";
import { reply } from "@/features/tickets/actions";
import { uploadFile } from "@/features/files/client";

vi.mock("@/features/tickets/actions", () => ({
  claim: vi.fn(),
  release: vi.fn(),
  reply: vi.fn(),
  resolve: vi.fn(),
  liveUrl: vi.fn(),
}));
vi.mock("@/features/files/client", () => ({ uploadFile: vi.fn() }));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));
const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

afterEach(cleanup);
beforeEach(() => vi.mocked(toast.error).mockClear());

/** A fake at the Live ticket boundary: tests push events in and read the frames sent out. */
function fakeRelay() {
  const sent: unknown[] = [];
  let handlers: Parameters<ConnectLive>[1] | undefined;
  const connect: ConnectLive = (_ticketId, h) => {
    handlers = h;
    queueMicrotask(h.onOpen);

    return { send: (frame) => void sent.push(frame), close: () => {} };
  };

  return {
    connect,
    sent,
    receive: (event: LiveEvent) => act(() => handlers!.onEvent(event)),
    drop: () => act(() => handlers!.onClose()),
  };
}

const saved: TicketMessage[] = [
  {
    id: 1,
    sender: "customer",
    senderName: "Maria",
    body: "One of the halaya pouches was leaking.",
    hasAttachment: false,
    createdAt: new Date("2026-10-19T02:12:00Z"),
  },
];

const renderConversation = (
  connect: ConnectLive,
  props: { canReply?: boolean } = {},
) =>
  render(
    <Conversation
      ticketId={208}
      messages={saved}
      viewerName="Bernice"
      customerName="Maria"
      canReply={props.canReply ?? true}
      note="Not yours"
      connect={connect}
    />,
  );

/** Send goes at once: there is no confirm dialog for a reply. */
const send = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Send" }));
};

const fromCustomer = (id: number, text: string): LiveEvent => ({
  type: "message",
  id: String(id),
  from: { userId: "c1", role: "Customer" },
  text,
  sentAt: "2026-10-19T02:30:00Z",
});

beforeEach(() => vi.clearAllMocks());

describe("live Conversation", () => {
  it("shows a Customer Message as it arrives, without a refresh", async () => {
    const relay = fakeRelay();
    renderConversation(relay.connect);

    await relay.receive(
      fromCustomer(2, "Replacement please, it is for Undas."),
    );

    expect(
      screen.getByText("Replacement please, it is for Undas."),
    ).toBeTruthy();
  });

  it("shows a Message that is both live and saved once", async () => {
    const relay = fakeRelay();
    renderConversation(relay.connect);

    await relay.receive(
      fromCustomer(1, "One of the halaya pouches was leaking."),
    );

    expect(
      screen.getAllByText("One of the halaya pouches was leaking."),
    ).toHaveLength(1);
  });

  it("relays a saved reply and shows it", async () => {
    const relay = fakeRelay();
    vi.mocked(reply).mockResolvedValue({ ok: true, messageId: 7 });
    renderConversation(relay.connect);

    await userEvent.type(screen.getByLabelText("Write a reply"), "On it!");
    await send();

    await waitFor(() => expect(screen.getByText("On it!")).toBeTruthy());
    expect(relay.sent).toEqual([{ type: "message", id: "7", text: "On it!" }]);
  });

  it("keeps a reply that could not be relayed", async () => {
    vi.mocked(reply).mockResolvedValue({ ok: true, messageId: 8 });
    const connect: ConnectLive = () => ({
      send: () => {
        throw new Error("down");
      },
      close: () => {},
    });
    renderConversation(connect);

    await userEvent.type(screen.getByLabelText("Write a reply"), "Still here");
    await send();

    await waitFor(() => expect(screen.getByText("Still here")).toBeTruthy());
  });

  it("sends at once, with no confirm dialog", async () => {
    vi.mocked(reply).mockClear();
    vi.mocked(reply).mockResolvedValue({ ok: true, messageId: 5 });
    renderConversation(fakeRelay().connect);

    await userEvent.type(screen.getByLabelText("Write a reply"), "On it");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => expect(reply).toHaveBeenCalled());
  });

  it("uploads the picked image straight to storage and sends only its reference", async () => {
    vi.mocked(reply).mockClear();
    vi.mocked(uploadFile).mockReset();
    vi.mocked(uploadFile).mockResolvedValue({
      ok: true, reference: "ready-ref", filename: "box.jpg", contentType: "image/jpeg", size: 3,
    });
    vi.mocked(reply).mockResolvedValue({ ok: true, messageId: 9 });
    renderConversation(fakeRelay().connect);

    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff])], "box.jpg", { type: "image/jpeg" });
    await userEvent.upload(screen.getByLabelText("Attach a file"), photo);
    expect(screen.getByAltText("Selected image: box.jpg")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(reply).toHaveBeenCalled());
    expect(uploadFile).toHaveBeenCalledWith("Tickets", photo, { ticketId: 208 });
    const form = vi.mocked(reply).mock.calls[0][1];
    expect(form.get("attachment")).toBe("ready-ref");
    expect(form.get("image")).toBeNull();
    await waitFor(() => expect(screen.queryByAltText("Selected image: box.jpg")).toBeNull());
  });

  it.each([
    ["receipt.pdf", "application/pdf"],
    ["clip.mp4", "video/mp4"],
    ["clip.mov", "video/quicktime"],
  ])("accepts %s and shows its file name as the preview", async (name, type) => {
    renderConversation(fakeRelay().connect);

    await userEvent.upload(screen.getByLabelText("Attach a file"), new File(["x"], name, { type }), { applyAccept: false });

    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByText(name)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("offers the allowed types to the picker", () => {
    renderConversation(fakeRelay().connect);

    const accept = screen.getByLabelText("Attach a file").getAttribute("accept")!;
    for (const type of ["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf", "video/mp4", "video/quicktime"])
      expect(accept).toContain(type);
  });

  it("says why an upload was refused and keeps what Staff wrote", async () => {
    vi.mocked(reply).mockClear();
    vi.mocked(uploadFile).mockReset();
    vi.mocked(uploadFile).mockResolvedValue({ ok: false, reason: "The file's contents do not match its claimed type. Choose the correct file." });
    renderConversation(fakeRelay().connect);

    await userEvent.type(screen.getByLabelText("Write a reply"), "See attached");
    await userEvent.upload(screen.getByLabelText("Attach a file"), new File(["x"], "fake.pdf", { type: "application/pdf" }), { applyAccept: false });
    await send();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The file's contents do not match its claimed type. Choose the correct file."));
    expect(reply).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Write a reply") as HTMLTextAreaElement).value).toBe("See attached");
    expect(screen.getByText("fake.pdf")).toBeTruthy();
  });

  it("shows the reply in the chat at once as sending, with the box empty and free for the next one", async () => {
    vi.mocked(reply).mockClear();
    const relay = fakeRelay();
    let finish!: (outcome: { ok: true; messageId: number }) => void;
    vi.mocked(reply).mockReturnValue(
      new Promise((resolve) => (finish = resolve)),
    );
    renderConversation(relay.connect);

    await userEvent.type(screen.getByLabelText("Write a reply"), "On its way");
    await send();

    // Shown before the server has answered, marked as sending; the button never spins.
    expect(screen.getByText("On its way")).toBeTruthy();
    expect(screen.getByText(/sending…/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sending…" })).toBeNull();
    const box = screen.getByLabelText("Write a reply") as HTMLTextAreaElement;
    expect(box.value).toBe("");
    expect(box.readOnly).toBe(false);
    // Nothing reaches the Customer before it is saved.
    expect(relay.sent).toEqual([]);

    await act(async () => finish({ ok: true, messageId: 11 }));
    await waitFor(() => expect(screen.queryByText(/sending…/)).toBeNull());
    expect(screen.getAllByText("On its way")).toHaveLength(1);
    expect(relay.sent).toEqual([{ type: "message", id: "11", text: "On its way" }]);
  });

  it("takes a second reply while the first is saving and saves them in the order sent", async () => {
    vi.mocked(reply).mockClear();
    const relay = fakeRelay();
    const finishes: ((outcome: { ok: true; messageId: number }) => void)[] = [];
    vi.mocked(reply).mockImplementation(
      () => new Promise((resolve) => void finishes.push(resolve)),
    );
    renderConversation(relay.connect);

    await userEvent.type(screen.getByLabelText("Write a reply"), "First");
    await send();
    await userEvent.type(screen.getByLabelText("Write a reply"), "Second");
    await send();

    expect(screen.getByText("First")).toBeTruthy();
    expect(screen.getByText("Second")).toBeTruthy();
    // The second waits for the first, so the Customer reads them in order.
    expect(reply).toHaveBeenCalledTimes(1);
    expect((vi.mocked(reply).mock.calls[0][1] as FormData).get("body")).toBe("First");

    await act(async () => finishes[0]({ ok: true, messageId: 21 }));
    await waitFor(() => expect(reply).toHaveBeenCalledTimes(2));
    expect((vi.mocked(reply).mock.calls[1][1] as FormData).get("body")).toBe("Second");
    await act(async () => finishes[1]({ ok: true, messageId: 22 }));

    await waitFor(() =>
      expect(relay.sent).toEqual([
        { type: "message", id: "21", text: "First" },
        { type: "message", id: "22", text: "Second" },
      ]),
    );
  });

  it("clears the text and file at once, shows the file in the chat, and puts both back when refused", async () => {
    vi.mocked(reply).mockClear();
    let finish!: (outcome: { ok: false; reason: "unavailable" }) => void;
    vi.mocked(reply).mockReturnValue(
      new Promise((resolve) => (finish = resolve)),
    );
    vi.mocked(uploadFile).mockResolvedValue({
      ok: true, reference: "ready-ref", filename: "box.jpg", contentType: "image/jpeg", size: 3,
    });
    URL.createObjectURL ??= () => "blob:preview";
    URL.revokeObjectURL ??= () => {};
    renderConversation(fakeRelay().connect);

    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff])], "box.jpg", {
      type: "image/jpeg",
    });
    await userEvent.upload(screen.getByLabelText("Attach a file"), photo);
    await userEvent.type(screen.getByLabelText("Write a reply"), "Try me");
    await send();

    expect(
      (screen.getByLabelText("Write a reply") as HTMLTextAreaElement).value,
    ).toBe("");
    expect(screen.queryByAltText("Selected image: box.jpg")).toBeNull();
    expect(screen.getByText("Try me")).toBeTruthy();
    expect(screen.getByText(/sending…/)).toBeTruthy();

    await act(async () => finish({ ok: false, reason: "unavailable" }));
    await waitFor(() =>
      expect(
        (screen.getByLabelText("Write a reply") as HTMLTextAreaElement).value,
      ).toBe("Try me"),
    );
    expect(screen.getByAltText("Selected image: box.jpg")).toBeTruthy();
    expect(screen.queryByText(/sending…/)).toBeNull();
    expect(toast.error).toHaveBeenCalled();
  });

  it("rolls a refused reply back with the reason and gives the words back", async () => {
    vi.mocked(reply).mockReset();
    vi.mocked(reply).mockResolvedValue({ ok: false, reason: "not-found" });
    renderConversation(fakeRelay().connect);
    await userEvent.type(screen.getByLabelText("Write a reply"), "Sorry for the wait");
    await send();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This Ticket no longer exists."));
    await waitFor(() => expect((screen.getByLabelText("Write a reply") as HTMLTextAreaElement).value).toBe("Sorry for the wait"));
    expect(screen.getAllByText("Sorry for the wait")).toHaveLength(1);
  });

  it("stops a reply at 5,000 characters and counts them under the box", async () => {
    vi.mocked(reply).mockReset();
    renderConversation(fakeRelay().connect);
    const box = screen.getByLabelText("Write a reply") as HTMLTextAreaElement;
    expect(box.getAttribute("maxLength")).toBe("5000");
    expect(screen.getByText("0/5,000")).toBeTruthy();
    await userEvent.click(box);
    await userEvent.paste("x".repeat(5001));

    expect(box.value).toHaveLength(5000);
    expect(screen.getByText("5,000/5,000")).toBeTruthy();
    expect(box.getAttribute("aria-invalid")).toBeNull();
  });

  it("sends on Enter and starts a new line on Shift+Enter", async () => {
    vi.mocked(reply).mockReset();
    vi.mocked(reply).mockResolvedValue({ ok: true, messageId: 31 });
    renderConversation(fakeRelay().connect);
    const box = screen.getByLabelText("Write a reply") as HTMLTextAreaElement;

    await userEvent.type(box, "Line one{Shift>}{Enter}{/Shift}Line two");
    expect(reply).not.toHaveBeenCalled();
    expect(box.value).toBe("Line one\nLine two");

    await userEvent.type(box, "{Enter}");
    await waitFor(() => expect(reply).toHaveBeenCalledTimes(1));
    expect(vi.mocked(reply).mock.calls[0][1].get("body")).toBe("Line one\nLine two");
    await waitFor(() => expect(box.value).toBe(""));
  });

  it("does not send an empty box on Enter", async () => {
    vi.mocked(reply).mockReset();
    renderConversation(fakeRelay().connect);

    await userEvent.type(screen.getByLabelText("Write a reply"), "{Enter}");

    expect(reply).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Write a reply") as HTMLTextAreaElement).value).toBe("");
  });

  it("reloads the thread after a reply with a file, so the file shows", async () => {
    vi.mocked(uploadFile).mockReset();
    vi.mocked(uploadFile).mockResolvedValue({ ok: true, reference: "ref", filename: "box.jpg", contentType: "image/jpeg", size: 3 });
    vi.mocked(reply).mockReset();
    vi.mocked(reply).mockResolvedValue({ ok: true, messageId: 32 });
    renderConversation(fakeRelay().connect);

    await userEvent.upload(screen.getByLabelText("Attach a file"), new File([new Uint8Array([0xff, 0xd8, 0xff])], "box.jpg", { type: "image/jpeg" }));
    await send();

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(screen.queryByAltText("Selected image: box.jpg")).toBeNull();
  });

  it("turns a link in a Message into one that opens in a new tab", async () => {
    const relay = fakeRelay();
    renderConversation(relay.connect);

    await relay.receive(fromCustomer(40, "Sundan: https://share.sandbox.lalamove.com?PH1&lang=en_PH."));

    const link = screen.getByRole("link", { name: "https://share.sandbox.lalamove.com?PH1&lang=en_PH" });
    expect(link.getAttribute("href")).toBe("https://share.sandbox.lalamove.com?PH1&lang=en_PH");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("puts the reply back and allows another try when sending throws", async () => {
    vi.mocked(reply).mockReset();
    vi.mocked(reply).mockRejectedValueOnce(new Error("network")).mockResolvedValue({ ok: true, messageId: 12 });
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderConversation(fakeRelay().connect);

    await userEvent.type(screen.getByLabelText("Write a reply"), "Flaky");
    await send();
    await waitFor(() => expect((screen.getByLabelText("Write a reply") as HTMLTextAreaElement).value).toBe("Flaky"));
    expect(toast.error).toHaveBeenCalled();

    await send();
    await waitFor(() => expect(reply).toHaveBeenCalledTimes(2));
  });

  it("does not store the file again when a refused reply is retried", async () => {
    vi.mocked(uploadFile).mockReset();
    vi.mocked(uploadFile).mockResolvedValue({ ok: true, reference: "ready-ref", filename: "a.pdf", contentType: "application/pdf", size: 1 });
    vi.mocked(reply).mockReset();
    vi.mocked(reply).mockResolvedValueOnce({ ok: false, reason: "unavailable" }).mockResolvedValue({ ok: true, messageId: 13 });
    renderConversation(fakeRelay().connect);

    await userEvent.upload(screen.getByLabelText("Attach a file"), new File(["x"], "a.pdf", { type: "application/pdf" }), { applyAccept: false });
    await send();
    await waitFor(() => expect(screen.getByText("a.pdf")).toBeTruthy());
    await send();

    await waitFor(() => expect(reply).toHaveBeenCalledTimes(2));
    expect(uploadFile).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reply).mock.calls[1][1].get("attachment")).toBe("ready-ref");
  });

  it.each([
    ["notes.txt", "text/plain", ["x"], "Choose a JPG, PNG, GIF, WebP, PDF, MP4 or MOV file."],
    ["empty.pdf", "application/pdf", [], "That file is empty. Choose a file with something in it."],
  ])("refuses %s before uploading it", async (name, type, bytes, message) => {
    vi.mocked(uploadFile).mockReset();
    renderConversation(fakeRelay().connect);

    await userEvent.upload(screen.getByLabelText("Attach a file"), new File(bytes, name, { type }), { applyAccept: false });

    expect(toast.error).toHaveBeenCalledWith(message);
    expect(screen.queryByText(name)).toBeNull();
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it("refuses a file over 25 MB before uploading it", async () => {
    renderConversation(fakeRelay().connect);
    const big = new File(["x"], "big.mp4", { type: "video/mp4" });
    Object.defineProperty(big, "size", { value: 25 * 1024 * 1024 + 1 });

    await userEvent.upload(screen.getByLabelText("Attach a file"), big, { applyAccept: false });

    expect(toast.error).toHaveBeenCalledWith("That file is over 25 MB. Choose a smaller file.");
    expect(screen.queryByText("big.mp4")).toBeNull();
  });
});
