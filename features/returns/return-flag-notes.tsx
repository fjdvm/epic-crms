import Link from "next/link";

import { PILL, Pill } from "@/features/tickets/pill";
import { cn } from "@/lib/utils";

import { ExplainFlag } from "./explain-flag";
import type { ReturnFlag } from "./return-flags";

const LABELS: Record<ReturnFlag["rule"], string> = {
  "frequent-returns": "3+ Returns in 90 days",
  "similar-photo": "Similar photo",
};

const DOT_BASE = "inline-block size-2.5 shrink-0 rounded-full";
/** The colour of each flag's dot in a list row: red needs a closer look than yellow; green has no flag. */
const DOTS: Record<ReturnFlag["rule"], string> = {
  "similar-photo": "bg-[#dc2626]",
  "frequent-returns": "bg-[#f59e0b]",
};
const CLEAR_DOT = "bg-[#16a34a]";
const CLEAR_LABEL = "No flags";

const LEGEND: { dot: string; label: string; meaning: string }[] = [
  { dot: DOTS["similar-photo"], label: LABELS["similar-photo"], meaning: "an evidence photo looks like one on another Return" },
  { dot: DOTS["frequent-returns"], label: LABELS["frequent-returns"], meaning: "this Customer asked for 3 or more Returns in 90 days" },
  { dot: CLEAR_DOT, label: CLEAR_LABEL, meaning: "nothing to check" },
];

/** What the dots in the Return column mean. Shown under the Returns table. */
export function ReturnFlagLegend() {
  return (
    <div data-return-flag-legend className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-[#e6e1ee] bg-[#faf8fc] px-4 py-3 text-xs text-[#6e6680]">
      <span className="font-medium text-[#1f1a2e]">Flags</span>
      {LEGEND.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-2">
          <span aria-hidden className={cn(DOT_BASE, item.dot)} />
          <span><span className="font-medium text-[#1f1a2e]">{item.label}</span>: {item.meaning}</span>
        </span>
      ))}
      <span className="ml-auto">Hover a dot to see the earlier Returns. Flags inform; they never block.</span>
    </div>
  );
}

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
  // In a list row: one coloured dot per flag (a green one when there are none), so the row keeps its height. The
  // legend under the table says what each colour means; the earlier Returns show on hover and open on the Return.
  if (compact) {
    if (!flags || flags.length === 0) {
      return (
        <span data-return-flags-clear title={CLEAR_LABEL} className="inline-flex">
          <span aria-hidden className={cn(DOT_BASE, CLEAR_DOT)} />
          <span className="sr-only">{CLEAR_LABEL}</span>
        </span>
      );
    }
    return (
      <ul data-return-flags className="inline-flex items-center gap-1">
        {flags.map((flag) => (
          <li key={flag.rule} title={`${LABELS[flag.rule]}. ${earlierTitle(flag)}`} className="inline-flex">
            <span aria-hidden data-dot={flag.rule} className={cn(DOT_BASE, DOTS[flag.rule])} />
            <span className="sr-only">
              {LABELS[flag.rule]}
              {flag.earlier.length > 0 && ` · ${flag.earlier.length}`}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  if (!flags || flags.length === 0) return null;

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
              <Link href={`/refund-requests/${earlier.id}`} className="font-medium text-[#5b2a86] hover:underline">{earlier.number}</Link>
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
