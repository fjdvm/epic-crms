"use client";

import { AlertTriangle } from "lucide-react";

export type CodFlagLine = { rule: string; label: string; reason: string };

/**
 * The flags that fired, each with the rule behind it. Rules only: no scores, no percentages, nothing blocked, and
 * no choice to make: Staff confirm as usual. The Customer is never told.
 */
export function CodConfirmPanel({ flags }: { flags: readonly CodFlagLine[] }) {
  return (
    <div data-testid="cod-confirm" className="space-y-3">
      <div className="space-y-2 rounded-lg bg-[#fdf1d8] p-3 text-[#8a5a00]">
        <p className="text-[13px] font-medium">Flags to check</p>
        <ul className="space-y-1.5">
          {flags.map((f) => (
            <li key={f.rule} className="flex items-start gap-2">
              <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              <span><span className="block text-[13px] font-medium">{f.label}</span><span className="block text-xs">{f.reason}</span></span>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-xs text-[#6e6680]">Flags are reasons to double-check, not a verdict. The Customer is never told about them.</p>
    </div>
  );
}
