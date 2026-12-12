"use client";

import { Lock, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { formatDate } from "@/features/customer-profiles/format";

import type { ConnectLive, LiveConnection, LiveEvent } from "./live";
import { connectLive } from "./live-socket";
import { ImageViewer, type ViewerImage } from "./image-viewer";
import { MessageAttachment } from "./message-attachment";
import type { TicketMessage } from "./ticket";
import { AI_ASSISTANT_NAME } from "./assistant-name";
import { NoteBox, Sending, useMessagesWithNotes } from "./notes";
import { Composer, type OutgoingReply, type SavedReply } from "./ticket-controls";
import { reply as replyAction } from "./actions";
import { refusalMessage } from "./refusals";
import { toast } from "sonner";
import { DraftPanel } from "./draft-panel";
import { useComposerMode } from "./composer-mode";
import { LinkedText } from "@/components/shared/linked-text";

const TIME = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Manila",
});

const RECONNECT_MS = 3_000;

/** A reply sent from this page, kept until the page's saved Messages hold it. */
interface PendingReply {
  key: string;
  seq: number;
  body: string;
  at: Date;
  /** The saved Message's id once the server confirms; null while it is still being saved. */
  savedId: number | null;
  /** The attached file, shown from a local preview while it uploads. */
  file: { url: string; type: string; name: string; size: number } | null;
}

const sameDay = (a: Date, b: Date) => formatDate(a) === formatDate(b);

/** "Maria · 10:12 AM"; the date comes first when the Message is not from the day of the one before it. */
function byline(message: TicketMessage, previous: TicketMessage | undefined): string {
  const time = TIME.format(message.createdAt);
  const when =
    previous && !sameDay(previous.createdAt, message.createdAt)
      ? `${formatDate(message.createdAt)}, ${time}`
      : time;

  return `${message.senderName} · ${when}`;
}

/** Messages as chat bubbles, Customer on the left and Staff on the right. */
export function Bubbles({ messages: saved, chat = false }: { messages: TicketMessage[]; /** The Conversations look: our replies in solid purple, the Customer's in white. */ chat?: boolean }) {
  const messages = useMessagesWithNotes(saved);
  const [viewing, setViewing] = useState<number | null>(null);

  // Every image in the chat, so the viewer can step through them.
  const images: ViewerImage[] = messages.flatMap((m) =>
    chat && m.attachmentUrl && !m.attachmentType?.startsWith("video/") && m.attachmentType !== "application/pdf"
      ? [
          {
            id: m.id,
            url: m.attachmentUrl,
            name: m.attachmentName ?? null,
            size: m.attachmentSize ?? null,
            senderName: m.senderName,
            sentAt: `${formatDate(m.createdAt)}, ${TIME.format(m.createdAt)}`,
            caption: m.body,
          },
        ]
      : [],
  );

  return (
    <>
      {messages.map((message, i) => {
        const fromAi = message.sender === "assistant";
        // Our side of the chat: Staff replies, and the AI's, which stay pale and signed so nobody takes them for a person's.
        const fromStaff = message.sender === "staff" || fromAi;
        // The bubble and its tail share one fill, so the tail reads as part of the bubble.
        const fill = fromAi ? "border border-dashed border-[#b99be0] bg-[#f7f2fc]" : chat && fromStaff ? "bg-[#5b2a86]" : fromStaff ? "bg-[#efe6f8]" : "bg-[#f3f1f6]";
        const light = chat && fromStaff && !fromAi;

        if (message.internal)
          return (
            <div key={message.id} className="flex justify-end">
              <div
                data-internal-note
                className="flex w-fit max-w-[75%] flex-col gap-1 rounded-lg border border-dashed border-[#e0c97a] bg-[#fff8e1] px-[14px] py-[10px]"
              >
                <p className="text-[13px] leading-[normal] font-semibold tracking-wide text-[#7a5b00] uppercase">
                  Internal note · only Staff see this
                </p>
                <p className="text-base leading-[normal] break-words whitespace-pre-wrap text-[#1f1a2e]">
                  <LinkedText text={message.body} />
                </p>
                <p className="text-[13px] leading-[normal] text-[#7a5b00]">
                  {message.sending ? (
                    <>
                      {message.senderName} · <Sending />
                    </>
                  ) : (
                    byline(message, messages[i - 1])
                  )}
                </p>
              </div>
            </div>
          );

        return (
          <div key={message.id} className={cn("flex", fromStaff && "justify-end")}>
            <div
              data-bubble={fromAi ? "assistant" : fromStaff ? "staff" : "customer"}
              className={cn(
                "relative flex w-fit max-w-[75%] flex-col gap-1 rounded-lg px-[14px] py-[10px]",
                light && "text-white",
                fill,
              )}
            >
              <span
                aria-hidden
                data-bubble-tail
                className={cn("absolute bottom-3 size-2.5 rotate-45", fromStaff ? "-right-1" : "-left-1", fromAi ? "hidden" : fill)}
              />
              {message.body && (
                <p className={cn("text-base leading-[normal] break-words whitespace-pre-wrap", light ? "text-white" : "text-[#1f1a2e]")}>
                  <LinkedText text={message.body} />
                </p>
              )}
              <MessageAttachment
                message={message}
                imageClassName="max-h-64 max-w-full rounded-lg object-contain"
                onOpenImage={
                  chat
                    ? () => {
                        const at = images.findIndex((img) => img.id === message.id);
                        if (at >= 0) setViewing(at);
                      }
                    : undefined
                }
              />
              <p className={cn("flex items-center gap-1 text-[13px] leading-[normal]", light ? "text-white/80" : fromAi ? "text-[#5b2a86]" : "text-[#6e6680]")}>
                {fromAi && <Sparkles aria-hidden className="size-3" />}
                {message.sending ? (
                  <>
                    {message.senderName} · <Sending />
                  </>
                ) : (
                  byline(message, messages[i - 1])
                )}
              </p>
            </div>
          </div>
        );
      })}
      {viewing !== null && <ImageViewer images={images} start={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

/**
 * The Ticket's Messages, kept current without a refresh. The database is the source of truth: the
 * page's saved Messages always show, and live ones are added to them, matched by id so a Message
 * that is both live and later reloaded shows once. A relay that fails loses nothing.
 */
export function Conversation({
  ticketId,
  messages,
  viewerName,
  customerName,
  note,
  canReply,
  canNote = false,
  draftDisabledReason,
  scrollable = false,
  readOnly = false,
  connect = connectLive,
}: {
  ticketId: number;
  messages: TicketMessage[];
  viewerName: string;
  customerName: string;
  /** Why the Staff member cannot reply, when they cannot. */
  note: string | null;
  canReply: boolean;
  /** Any Staff member may add an Internal note, claimer or not; the page must hold a NotesProvider. */
  canNote?: boolean;
  /** Staff and Managers get the draft panel; undefined (Admin) shows none. Null means on, a string is why it is off. */
  draftDisabledReason?: string | null;
  /** Fill the parent's height: the Messages scroll inside it and the reply box stays in view. */
  scrollable?: boolean;
  /** Admin read the chat and never reply, write notes or run AI: the box gives way to a one-line reason. */
  readOnly?: boolean;
  connect?: ConnectLive;
}) {
  const router = useRouter();
  const [live, setLive] = useState<TicketMessage[]>([]);
  const line = useRef<LiveConnection | null>(null);
  const refresh = useRef(router.refresh);

  useEffect(() => {
    refresh.current = router.refresh;
  });

  /** Replies sent from this page: shown the moment they leave the box, "sending…" until the server saves them. */
  const [outgoing, setOutgoing] = useState<PendingReply[]>([]);
  const counter = useRef(0);

  const shown = useMemo(() => {
    const saved = new Set(messages.map((m) => m.id));
    const liveOnly = live.filter((m) => !saved.has(m.id));
    const known = new Set([...saved, ...liveOnly.map((m) => m.id)]);

    return [
      ...messages,
      ...liveOnly,
      ...outgoing
        .filter((r) => r.savedId === null || !known.has(r.savedId))
        .map(
          (r): TicketMessage => ({
            id: r.savedId ?? -r.seq,
            sender: "staff",
            senderName: viewerName,
            body: r.body,
            hasAttachment: r.file !== null,
            attachmentUrl: r.file?.url ?? null,
            attachmentType: r.file?.type ?? null,
            attachmentName: r.file?.name ?? null,
            attachmentSize: r.file?.size ?? null,
            sending: r.savedId === null,
            createdAt: r.at,
          }),
        ),
    ];
  }, [messages, live, outgoing, viewerName]);

  // Once the page's saved Messages hold a reply, its local copy (and its preview address) is let go.
  useEffect(() => {
    const saved = new Set(messages.map((m) => m.id));
    const done = outgoing.filter((r) => r.savedId !== null && saved.has(r.savedId));
    if (done.length === 0) return;
    for (const r of done) if (r.file?.url.startsWith("blob:")) URL.revokeObjectURL(r.file.url);
    setOutgoing((current) => current.filter((r) => !done.includes(r)));
  }, [messages, outgoing]);

  const add = useCallback((message: TicketMessage) => {
    setLive((current) => (current.some((m) => m.id === message.id) ? current : [...current, message]));
  }, []);

  useEffect(() => {
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let wasDown = false;

    const open = () => {
      line.current = connect(ticketId, {
        // Anything relayed while the line was down is gone, so a reconnect reloads the saved Messages.
        onOpen: () => {
          if (wasDown) refresh.current();
          wasDown = false;
        },
        onEvent: (event: LiveEvent) => {
          if (event.type !== "message") return;

          const id = Number(event.id);
          if (!Number.isInteger(id)) return;

          add({
            id,
            sender: event.from.role === "Customer" ? "customer" : event.from.role === "Assistant" ? "assistant" : "staff",
            senderName: event.from.role === "Customer" ? customerName : event.from.role === "Assistant" ? AI_ASSISTANT_NAME : viewerName,
            body: event.text,
            hasAttachment: false,
            createdAt: new Date(event.sentAt),
          });
          // A Customer Message can reopen a Resolved Ticket, which the header shows.
          if (event.from.role === "Customer") refresh.current();
        },
        onClose: () => {
          line.current = null;
          wasDown = true;
          if (!stopped) retry = setTimeout(open, RECONNECT_MS);
        },
      });
    };

    open();

    return () => {
      stopped = true;
      clearTimeout(retry);
      line.current?.close();
      line.current = null;
    };
  }, [ticketId, connect, add, customerName, viewerName]);

  /** A reply has left the box: it shows in the chat at once. */
  const sending = (reply: OutgoingReply) => {
    const seq = ++counter.current;
    const file = reply.file
      ? {
          url: typeof URL.createObjectURL === "function" ? URL.createObjectURL(reply.file) : "",
          type: reply.file.type,
          name: reply.file.name,
          size: reply.file.size,
        }
      : null;
    setOutgoing((current) => [...current, { key: `reply-${seq}`, seq, body: reply.body, at: new Date(), savedId: null, file }]);

    return `reply-${seq}`;
  };

  /** The server refused the reply: it leaves the chat (the Composer says why and puts the text back). */
  const failed = (key: string) =>
    setOutgoing((current) => {
      const gone = current.find((r) => r.key === key);
      if (gone?.file?.url.startsWith("blob:")) URL.revokeObjectURL(gone.file.url);
      return current.filter((r) => r.key !== key);
    });

  /** After a reply is saved: relay it to the Customer and reload the thread so the saved copy (and its file) takes over. */
  const saved = (key: string, message: SavedReply) => {
    setOutgoing((current) => current.map((r) => (r.key === key ? { ...r, savedId: message.id } : r)));
    refresh.current();

    // Saved first; a line that is down or refuses the frame loses nothing, the Customer sees it on reload.
    try {
      line.current?.send({ type: "message", id: String(message.id), text: message.body });
    } catch (error) {
      console.error("Reply saved but could not be relayed live", error);
    }
  };

  const scroller = useRef<HTMLDivElement>(null);

  // Show the newest Message: on opening the chat, and whenever one arrives.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [shown.length]);

  const [reply, setReply] = useState("");
  const [draftId, setDraftId] = useState<number | null>(null);

  /** Send an AI suggestion as the reply: shown at once, saved behind the scenes, taken back with the reason if refused. */
  const sendDraft = async (text: string, id: number) => {
    const key = sending({ body: text.trim(), file: null });
    try {
      const form = new FormData();
      form.set("body", text);
      form.set("draftId", String(id));
      const result = await replyAction(ticketId, form);
      if (!result.ok) {
        failed(key);
        toast.error(refusalMessage(result));
        return;
      }
      saved(key, { id: result.messageId, body: text.trim(), hasAttachment: false });
    } catch (error) {
      console.error("Drafted reply could not be sent", error);
      failed(key);
      toast.error("Could not send the reply. Please try again.");
    }
  };

  const draftPanel = draftDisabledReason !== undefined && (
    <DraftPanel
      ticketId={ticketId}
      disabledReason={draftDisabledReason}
      replyText={reply}
      canSend={canReply}
      onSend={sendDraft}
      onUse={(text, id) => { setReply(text); setDraftId(id); }}
    />
  );
  const bubbles = <Bubbles messages={shown} chat={scrollable} />;

  const replyArea = (
    <>
      {!scrollable && draftPanel}
      {canReply ? (
        <Composer ticketId={ticketId} onSending={sending} onSaved={saved} onFailed={failed} value={reply} onValueChange={setReply} draftId={draftId} onDraftSent={() => setDraftId(null)} />
      ) : (
        <p className="text-sm leading-[normal] text-[#6e6680]">{note}</p>
      )}
    </>
  );

  // In Conversations the ⋯ menu opens the Internal note; there is no AI suggestion there (owner's request, 2026-12-12).
  const composer = useComposerMode();
  const noting = Boolean(composer?.noting) && canNote;

  const footer = (
    <>
      {replyArea}
      {canNote && <NoteBox />}
    </>
  );

  if (!scrollable) {
    return (
      <>
        {bubbles}
        {footer}
      </>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scroller} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-[#faf9fc] p-3">
        {bubbles}
      </div>
      {readOnly ? (
        <p className="flex shrink-0 items-center gap-1.5 border-t border-[#e6e1ee] bg-white px-3 py-2 text-[13px] leading-[normal] text-[#6e6680]">
          <Lock aria-hidden className="size-3" />
          Read-only · Admin can read chats but never reply or run AI.
        </p>
      ) : (
      <div className="flex flex-col gap-3 border-t border-[#e6e1ee] bg-white px-3 pt-2 pb-3">
        {noting ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <p className="text-[13px] font-semibold leading-[normal] text-[#1f1a2e]">Internal note</p>
              <button type="button" onClick={() => composer?.setNoting(false)}
                className="cursor-pointer text-[13px] font-medium leading-[normal] text-[#5b2a86]">
                Back to reply
              </button>
            </div>
            <NoteBox inline />
          </div>
        ) : (
          <>
            {canReply ? (
              <Composer ticketId={ticketId} onSending={sending} onSaved={saved} onFailed={failed} value={reply} onValueChange={setReply} draftId={draftId} onDraftSent={() => setDraftId(null)} />
            ) : (
              <p className="text-sm leading-[normal] text-[#6e6680]">{note}</p>
            )}
          </>
        )}
        {!noting && (
          <p className="px-2 text-xs leading-[normal] text-[#6e6680]">
            Only the claimer can reply. Nothing sends until you press Send. Images: JPG or PNG up to 5 MB.
          </p>
        )}
      </div>
      )}
    </div>
  );
}
