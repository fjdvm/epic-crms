import { Pill, PILL } from "@/features/tickets/pill";

import { isUnreachable, UNREACHABLE_BADGE } from "./failed-delivery";

/** Shown while the Order's open failed delivery is "Recipient unreachable"; nothing otherwise. */
export function UnreachableBadge({ order }: { order: { failedOpen?: boolean; failedReason?: string | null } }) {
  if (!order.failedOpen || !isUnreachable(order.failedReason)) return null;
  return <Pill className={PILL.amber}>{UNREACHABLE_BADGE}</Pill>;
}
