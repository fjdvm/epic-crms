import { cn } from "@/lib/utils";

import { LALAMOVE_STEPS, lalamoveStatusLabel } from "./fulfilment";

/**
 * Where a Lalamove delivery is, as Lalamove's own stages: Assigning, On going, Picked up, Delivered. Shown on a card
 * while Lalamove's booking is out, beside Mark as delivered: Lalamove marks it delivered itself, and Staff may also mark
 * it by hand (owner's decision, 2026-12-08). The stage
 * follows the booking's saved status, which Lalamove's webhook (or the missed-webhook check) keeps up to date.
 * A status outside the four (or none yet) shows Assigning as current, since a live booking starts there.
 */
export function LalamoveSteps({ status, className }: { status: string | null | undefined; className?: string }) {
  const found = LALAMOVE_STEPS.indexOf(status as (typeof LALAMOVE_STEPS)[number]);
  const current = found === -1 ? 0 : found;
  return (
    <ol aria-label="Lalamove delivery stage" className={cn("flex items-center justify-center gap-1 text-[11px] leading-[normal]", className)}>
      {LALAMOVE_STEPS.map((step, index) => (
        <li
          key={step}
          aria-current={index === current ? "step" : undefined}
          className={cn(
            "flex items-center gap-1 whitespace-nowrap",
            index < current && "text-[#5b2a86]",
            index === current && "font-semibold text-[#5b2a86]",
            index > current && "text-[#71717a]",
          )}
        >
          {index > 0 && <span aria-hidden className={cn("h-px w-2", index <= current ? "bg-[#5b2a86]" : "bg-[#d4d0dc]")} />}
          <span aria-hidden className={cn("size-1.5 rounded-full", index <= current ? "bg-[#5b2a86]" : "bg-[#d4d0dc]")} />
          {lalamoveStatusLabel(step)}
        </li>
      ))}
    </ol>
  );
}
