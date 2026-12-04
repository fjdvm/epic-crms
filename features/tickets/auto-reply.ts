import type { Closed } from "@/lib/manila-time";

/**
 * When the AI answers a Conversation by itself (owner's decision, 2026-12-04, #881): the fourth exception to "AI never
 * acts on its own", with the Order assistant's limits (the storefront enforces them). These numbers are fixed in code,
 * like every AI feature's; working hours and holidays are business settings in Commerce Settings.
 */
export const AUTO_REPLY_TRIGGERS = ["manual", "off_hours", "holiday", "nobody_online", "no_reply"] as const;
export type AutoReplyTrigger = (typeof AUTO_REPLY_TRIGGERS)[number];

/** Nobody has used CREOMS for this long: the team is away. */
export const NOBODY_ONLINE_MINUTES = 15;
/** A Customer Message has waited this long with no Staff reply. */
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
  /** The last time any Staff member used CREOMS; null when nobody has. */
  lastStaffSeen: Date | null;
  now: Date;
}

const minutes = (n: number) => n * 60_000;

/** Why the AI should answer this Message now, or null to leave it to Staff. */
export function autoReplyTrigger(message: WaitingMessage, team: TeamState): AutoReplyTrigger | null {
  const waited = team.now.getTime() - message.sentAt.getTime();
  if (waited > MAX_WAIT_HOURS * 3_600_000) return null;
  if (message.autoOn) return "manual";
  if (team.closed) return team.closed;
  if (!team.lastStaffSeen || team.now.getTime() - team.lastStaffSeen.getTime() >= minutes(NOBODY_ONLINE_MINUTES)) return "nobody_online";
  if (waited >= minutes(NO_REPLY_MINUTES)) return "no_reply";
  return null;
}

/** The plain words for the Conversation header. */
export const TRIGGER_LABELS: Record<AutoReplyTrigger, string> = {
  manual: "Auto is on",
  off_hours: "outside working hours",
  holiday: "a holiday",
  nobody_online: "nobody is online",
  no_reply: "no reply in 15 minutes",
};
