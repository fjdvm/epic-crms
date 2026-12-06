import { PILL, Pill } from "@/features/tickets/pill";

import { PHASE_PILLS, phaseOf, phaseWord, type PhaseInput } from "./order-phase";
import type { PaymentLabel } from "./orders";

const PAYMENT_PILLS: Record<PaymentLabel, string> = {
  Paid: PILL.green,
  Unpaid: PILL.amber,
  Cancelled: PILL.grey,
};

/** The Order's phase (To pay, To ship…; To ship shows its step, To pack or Packed), coloured by phase. */
export function StatusPill({ order }: { order: PhaseInput }) {
  return <Pill className={PHASE_PILLS[phaseOf(order)]}>{phaseWord(order)}</Pill>;
}

export function PaymentPill({ label }: { label: PaymentLabel }) {
  return <Pill className={PAYMENT_PILLS[label]}>{label}</Pill>;
}
