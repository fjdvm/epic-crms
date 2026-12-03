import Link from "next/link";

import { PILL, Pill } from "@/features/tickets/pill";

import { ExplainFlag } from "./explain-flag";
import type { ReturnFlag } from "./return-flags";

const LABELS: Record<ReturnFlag["rule"], string> = {
  "frequent-returns": "3+ Returns in 90 days",
  "similar-photo": "Similar photo",
};

const TITLE_LIMIT = 10;

/** The hover text on a list row's pill: the earlier Returns, cut short when there are many. */
function earlierTitle(flag: ReturnFlag): string {
  const numbers = flag.earlier.map((e) => e.number);
  if (numbers.length === 0) return LABELS[flag.rule];
  const shown = numbers.slice(0, TITLE_LIMIT).join(", ");
  const more = numbers.length > TITLE_LIMIT ? ` +${numbers.length - TITLE_LIMIT} more` : "";
  return `Earlier: ${shown}${more}`;
}

/** The rule a flag fired on and the earlier Returns to compare. A flag informs Staff; it never blocks. */
export function ReturnFlagNotes({ flags, compact = false, explain }: {
  flags?: ReturnFlag[];
  compact?: boolean;
  /** On the Return only: Managers may ask for an explanation; kept ones are shown to Managers and Admin. */
  explain?: { returnId: number; canExplain: boolean; kept: Partial<Record<ReturnFlag["rule"], string>> };
}) {
  if (!flags || flags.length === 0) return null;

  // In a list row: one short pill per flag, so the row keeps its height. The earlier Returns open on the Return.
  if (compact) {
    return (
      <ul data-return-flags className="mt-1 flex flex-wrap gap-1">
        {flags.map((flag) => (
          <li key={flag.rule} title={earlierTitle(flag)}>
            <Pill className={PILL.amber}>
              {LABELS[flag.rule]}
              {flag.earlier.length > 0 && ` · ${flag.earlier.length}`}
            </Pill>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ul data-return-flags className="space-y-2">
      {flags.map((flag) => (
        <li key={flag.rule} className="text-sm text-[#1f1a2e]">
          <Pill className={PILL.amber}>{LABELS[flag.rule]}</Pill>
          <span className="ml-2">{flag.text}</span>{" "}
          <span className="text-[#6e6680]">Earlier:</span>{" "}
          {flag.earlier.map((earlier, i) => (
            <span key={earlier.id}>
              {i > 0 && ", "}
              <Link href={`/returns/${earlier.id}`} className="font-medium text-[#5b2a86] hover:underline">{earlier.number}</Link>
            </span>
          ))}
          {explain && (
            <ExplainFlag returnId={explain.returnId} rule={flag.rule} kept={explain.kept[flag.rule]} canExplain={explain.canExplain} />
          )}
        </li>
      ))}
    </ul>
  );
}
