import { cn } from "@/lib/utils";

import { PHASE_LABELS, PHASE_PILLS, phaseOf, shipStep, type PhaseInput } from "./order-phase";

const CHIP = "rounded-full px-2.5 py-[3px] text-xs font-medium";

/** A board card's phase, and inside To ship its step (To pack or Packed), so Staff see what is next. */
export function PhaseChips({ order }: { order: PhaseInput }) {
  const phase = phaseOf(order);
  const step = shipStep(order);
  return (
    <span className="flex items-center gap-1">
      <span className={cn(CHIP, PHASE_PILLS[phase])}>{PHASE_LABELS[phase]}</span>
      {step && <span className={cn(CHIP, "border border-[#e6e1ee] bg-white text-[#5b2a86]")}>{step}</span>}
    </span>
  );
}
