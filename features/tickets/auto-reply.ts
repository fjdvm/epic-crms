import type { Closed } from "@/lib/manila-time";

/**
 * When the AI answers a Conversation by itself (owner's decision, 2026-12-04, #881): the fourth exception to "AI never
 * acts on its own", with the Order assistant's limits (the storefront enforces them). These numbers are fixed in code,
 * like every AI feature's; working hours and holidays are business settings in Commerce Settings.
 */
// "nobody_online" is no longer chosen (2026-12-05); it stays so older answers keep their label.
export const AUTO_REPLY_TRIGGERS = ["manual", "off_hours", "holiday", "nobody_online", "no_reply"] as const;
export type AutoReplyTrigger = (typeof AUTO_REPLY_TRIGGERS)[number];

/**
 * During working hours, a Customer Message waits this long for a Staff reply before the AI answers. Outside working
 * hours and on holidays the AI answers at once (owner's decision, 2026-12-05).
 */
export const NO_REPLY_MINUTES = 15;
/** Older Customer Messages are left for Staff; the AI never answers a stale conversation. */
export const MAX_WAIT_HOURS = 72;

export interface WaitingMessage {
  ticketId: number;
  /** The Ticket's latest Customer-visible Message, from the Customer and not yet answered. */
  customerMessageId: number;
  sentAt: Date;
  /** Staff switched the Ticket's Auto on. */
  autoOn: boolean;
}

export interface TeamState {
  /** Why the shop is closed now (outside working hours or a holiday), or null while it works. */
  closed: Closed | null;
  now: Date;
}

const minutes = (n: number) => n * 60_000;

/** Why the AI should answer this Message now, or null to leave it to Staff for now. */
export function autoReplyTrigger(message: WaitingMessage, team: TeamState): AutoReplyTrigger | null {
  const waited = team.now.getTime() - message.sentAt.getTime();
  if (waited > MAX_WAIT_HOURS * 3_600_000) return null;
  if (message.autoOn) return "manual";
  if (team.closed) return team.closed;
  if (waited >= minutes(NO_REPLY_MINUTES)) return "no_reply";
  return null;
}

/** When a Message the AI left to Staff during working hours is due: 15 minutes after it was sent. */
export function noReplyDueAt(message: WaitingMessage): Date {
  return new Date(message.sentAt.getTime() + minutes(NO_REPLY_MINUTES));
}

/** The plain words for the Conversation header. */
export const TRIGGER_LABELS: Record<AutoReplyTrigger, string> = {
  manual: "Auto is on",
  off_hours: "outside working hours",
  holiday: "a holiday",
  nobody_online: "nobody is online",
  no_reply: "no reply in 15 minutes",
};
