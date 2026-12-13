"use client";

import { CharCount } from "@/components/ui/char-count";
import { FileText, Paperclip, SendHorizontal, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { useOptimisticAction } from "@/hooks/use-optimistic-action";

import { uploadFile } from "@/features/files/client";
import { checkFileInfo, FILE_TYPES, type FileContentType } from "@/features/files/policy";

import { claim, reply } from "./actions";
import { useClaim } from "./claim";
import { refusalMessage } from "./refusals";
import { HoldDialog } from "./hold-dialog";
import { ClaimFromButton, EscalateDialog, EscalationManagerButtons } from "./escalate-ui";
import { ReassignTicketDialog } from "./reassign-dialog";
import { useHold } from "./hold";
import { FieldError, invalidProps } from "@/components/ui/field-error";
import { MESSAGE_MAX } from "./tickets";

const REPLY_TOO_LONG = refusalMessage({ ok: false, reason: "message-too-long" });

const OUTLINE =
  "rounded-lg border border-[#e6e1ee] bg-white px-[14px] py-[9px] text-sm font-medium leading-[normal] whitespace-nowrap text-[#1f1a2e] disabled:opacity-50";
const PRIMARY =
  "rounded-lg bg-[#5b2a86] px-[14px] py-[9px] text-sm font-medium leading-[normal] whitespace-nowrap text-white disabled:opacity-50";

/** Claim from the Tickets list; the Ticket then leaves the list for the Claimer's Conversations inbox. */
export function ClaimButton({ ticketId }: { ticketId: number }) {
  const { state: claimed, pending, run } = useOptimisticAction(false);

  if (claimed)
    return <span className="text-sm leading-[normal] font-medium text-[#6e6680]">Claimed</span>;

  return (
    <button
      type="button"
      className={OUTLINE}
      disabled={pending}
      onClick={() => run(true, () => claim(ticketId, crypto.randomUUID()), { refusal: refusalMessage })}
    >
      Claim
    </button>
  );
}

export function TicketActions({
  ticketId,
  withReply = true,
  withRelease = true,
  canReassign = false,
  canEscalate = false,
  className,
}: {
  ticketId: number;
  /** A Manager-level viewer sees Claim (from someone else), Escalate on any held Ticket, Reassign, Take ticket and Send back. */
  canReassign?: boolean;
  /** The Ticket page knows the escalation; the Conversations page does not offer Escalate. */
  canEscalate?: boolean;
  /** Offer the Reply link to the composer; off where the composer sits beside the actions. */
  withReply?: boolean;
  /** Off where Release sits in a ⋯ menu instead. */
  withRelease?: boolean;
  className?: string;
}) {
  const { claimer, isClaimer, escalation, pending: claiming, claim: claimTicket, release: releaseTicket } = useClaim();
  const claimed = claimer !== null;
  const { status, pending: holding, takeOffHold } = useHold();

  return (
    <div className={cn("flex shrink-0 items-center gap-2", className)}>
      {status !== "completed" && !claimed && (
        <button
          type="button"
          className={OUTLINE}
          disabled={claiming}
          onClick={claimTicket}
        >
          Claim
        </button>
      )}
      {withRelease && status !== "completed" && isClaimer && !escalation && (
        <button
          type="button"
          className={OUTLINE}
          disabled={claiming}
          onClick={releaseTicket}
        >
          Release
        </button>
      )}
      {status !== "completed" && claimed && !isClaimer && canReassign && !escalation && <ClaimFromButton ticketId={ticketId} />}
      {status !== "completed" && canEscalate && (isClaimer || (claimed && canReassign)) && !escalation && <EscalateDialog ticketId={ticketId} />}
      {status !== "completed" && canReassign && <EscalationManagerButtons ticketId={ticketId} />}
      {status !== "completed" && claimed && canReassign && <ReassignTicketDialog ticketId={ticketId} />}
      {status === "open" && isClaimer && <HoldDialog ticketId={ticketId} />}
      {status === "on_hold" && isClaimer && (
        <button type="button" className={OUTLINE} disabled={holding} onClick={takeOffHold}>
          Take off hold
        </button>
      )}
      {withReply && status !== "completed" && (!claimed || isClaimer) && (
        <a href="#reply" className={PRIMARY}>
          Reply
        </a>
      )}
    </div>
  );
}

const ACCEPT = FILE_TYPES.join(",");

/** A reply that has just left the box: what the chat shows at once, before the server has saved it. */
export interface OutgoingReply {
  body: string;
  file: File | null;
}

/** The reply was saved: its Message id, so the chat can relay it live and match the saved copy. */
export interface SavedReply {
  id: number;
  body: string;
  hasAttachment: boolean;
}

/**
 * Sends one reply, file first when there is one. Never throws: a refusal comes back with the words to show.
 * `uploaded` remembers a file already stored for a reply that was then refused, so a retry does not store it again.
 */
async function saveReply(
  ticketId: number,
  text: string,
  file: File | null,
  draftId: number | null,
  uploaded: { current: { file: File; reference: string } | null },
): Promise<{ ok: true; messageId: number } | { ok: false; message: string }> {
  try {
    const form = new FormData();
    form.set("body", text);
    if (draftId !== null) form.set("draftId", String(draftId));

    if (file) {
      if (uploaded.current?.file !== file) {
        // Straight to file-storage; only the signed reference reaches the server action.
        const result = await uploadFile("Tickets", file, { ticketId });
        if (!result.ok) return { ok: false, message: result.reason };
        uploaded.current = { file, reference: result.reference };
      }
      form.set("attachment", uploaded.current.reference);
    }

    const sent = await reply(ticketId, form);
    if (!sent.ok) return { ok: false, message: refusalMessage(sent) };
    uploaded.current = null;

    return { ok: true, messageId: sent.messageId };
  } catch (error) {
    console.error("Reply could not be sent", error);

    return { ok: false, message: refusalMessage({ ok: false, reason: "unavailable" }) };
  }
}

/**
 * The reply box. Sending is instant: the reply leaves the box at once (`onSending` shows it in the chat), the box
 * stays free for the next one, and the replies are saved behind the scenes one after another, in the order sent.
 * A refused reply is taken back (`onFailed`), said out loud, and its text and file return to the box.
 */
export function Composer({
  ticketId,
  onSending,
  onSaved,
  onFailed,
  value,
  onValueChange,
  draftId = null,
  onDraftSent,
}: {
  ticketId: number;
  /** The reply has left the box; returns a key that names it in `onSaved` or `onFailed`. */
  onSending?: (reply: OutgoingReply) => string;
  /** The server saved the reply. */
  onSaved?: (key: string, saved: SavedReply) => void;
  /** The server refused the reply, or it could not be sent; the reason has been shown. */
  onFailed?: (key: string) => void;
  /** Optional controlled reply text, so a Drafted reply can be put in the box. */
  value?: string;
  onValueChange?: (text: string) => void;
  /** The saved Drafted reply this text came from, so the send is recorded as drafted or edited. */
  draftId?: number | null;
  /** The Drafted reply has left the box, so the next reply is not recorded as drafted. */
  onDraftSent?: () => void;
}) {
  const [ownText, setOwnText] = useState("");
  const text = value ?? ownText;
  // Saves finish after later renders, so the text they put back is read from here, never from a stale render.
  const current = useRef(text);
  current.current = text;
  const setText = (next: string | ((current: string) => string)) => {
    const resolved = typeof next === "function" ? next(current.current) : next;
    current.current = resolved;
    setOwnText(resolved);
    onValueChange?.(resolved);
  };
  const picker = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  // The same limit the server holds, said under the box as Staff type, so a long reply never travels to be refused.
  const tooLong = text.trim().length > MESSAGE_MAX ? REPLY_TOO_LONG : null;

  // The box grows with what is typed (up to its max height, then scrolls) and shrinks back when text is removed or sent.
  useLayoutEffect(() => {
    const box = area.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [text]);
  const [picked, setPicked] = useState<{ file: File; url?: string } | null>(
    null,
  );
  const file = picked?.file ?? null;
  const preview = picked?.url;

  const pickedOf = (next: File) => ({
    file: next,
    url:
      next.type.startsWith("image/") && typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(next)
        : undefined,
  });

  // The preview address is made when the file is picked, not in an effect, so it survives Strict Mode remounts.
  const setFile = (next: File | null) =>
    setPicked((current) => {
      if (current?.url) URL.revokeObjectURL(current.url);

      return next ? pickedOf(next) : null;
    });

  const choose = (next: File | undefined) => {
    if (!next) return;

    // Said here as well as by the upload module, so a big file never travels just to be refused.
    const refusal = checkFileInfo("Tickets", {
      filename: next.name,
      contentType: next.type as FileContentType,
      size: next.size,
    });

    if (refusal) toast.error(refusal);
    else setFile(next);

    if (picker.current) picker.current.value = "";
  };

  /** The replies still being saved, chained so they reach the server in the order they were sent. */
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** A file already uploaded for a reply that was then refused, so a retry does not store it again. */
  const uploaded = useRef<{ file: File; reference: string } | null>(null);

  const send = () => {
    if (tooLong || (!text.trim() && !file)) return;

    const sentText = text;
    const sentFile = file;
    const sentDraft = draftId;
    const key = onSending?.({ body: sentText.trim(), file: sentFile }) ?? "";

    // The box is empty and free at once; the reply is already in the chat.
    setText("");
    if (sentFile) setFile(null);
    if (sentDraft !== null) onDraftSent?.();

    queue.current = queue.current.then(async () => {
      const result = await saveReply(ticketId, sentText, sentFile, sentDraft, uploaded);

      if (!result.ok) {
        onFailed?.(key);
        toast.error(result.message);
        // The words and the file come back, unless something new has been started in the box since.
        setText((now) => now || sentText);
        if (sentFile) setPicked((now) => now ?? pickedOf(sentFile));
        return;
      }

      onSaved?.(key, { id: result.messageId, body: sentText.trim() || "Sent a file", hasAttachment: sentFile !== null });
    });
  };

  return (
    <div className="space-y-2">
      {file && (
        <div className="relative w-fit">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element -- local preview of the picked file
            <img
              src={preview}
              alt={`Selected image: ${file.name}`}
              className="size-16 rounded-lg object-cover"
            />
          ) : (
            <span className="flex max-w-64 items-center gap-1.5 rounded-lg bg-[#f3f1f6] px-2.5 py-2 text-xs leading-[normal] break-all text-[#5b2a86]">
              <FileText aria-hidden className="size-4 shrink-0" />
              {file.name}
            </span>
          )}
          <button
            type="button"
            aria-label={`Remove ${file.name}`}
            className="absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full border border-[#e6e1ee] bg-white text-[#1f1a2e] shadow"
            onClick={() => setFile(null)}
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
      )}
      <div className="flex items-end gap-2 rounded-2xl border border-[#e4e4e7] bg-white py-1.5 pr-1.5 pl-2 shadow-xs transition-[border-color,box-shadow] focus-within:border-[#b794d6] focus-within:ring-2 focus-within:ring-[#b794d6]/30">
        <input
          ref={picker}
          type="file"
          accept={ACCEPT}
          aria-label="Attach a file"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => choose(e.target.files?.[0])}
        />
        <button
          type="button"
          aria-label="Attach file"
          title="Attach file"
          className="flex size-9 shrink-0 items-center justify-center rounded-full text-[#6e6680] transition-colors hover:bg-[#f3f1f6] hover:text-[#5b2a86]"
          onClick={() => picker.current?.click()}
        >
          <Paperclip aria-hidden className="size-[18px]" />
        </button>
        <textarea
          id="reply"
          rows={1}
          ref={area}
          aria-label="Write a reply"
          placeholder="Write a reply…"
          value={text}
          maxLength={MESSAGE_MAX}
          {...invalidProps("reply-error", tooLong)}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends; Shift+Enter starts a new line. A key that ends an IME composition is left alone.
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send();
          }}
          className="my-1.5 max-h-40 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent text-sm leading-[1.6] text-[#1f1a2e] outline-none placeholder:text-[#9a93a8]"
        />
        <button
          type="button"
          aria-label="Send"
          title="Send"
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#5b2a86] text-white transition-colors hover:bg-[#4a2270] disabled:cursor-not-allowed disabled:opacity-60"
          disabled={tooLong !== null || (!text.trim() && !file)}
          onClick={send}
        >
          <SendHorizontal aria-hidden className="size-[18px]" />
        </button>
      </div>
      <div className="flex items-start justify-between gap-2 px-3">
        <FieldError id="reply-error" message={tooLong} />
        <CharCount value={text} max={MESSAGE_MAX} className="ml-auto" />
      </div>
    </div>
  );
}
