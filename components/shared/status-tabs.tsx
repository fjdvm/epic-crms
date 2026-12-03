"use client";

import Link from "next/link";

import { cn } from "@/lib/utils";

export interface StatusTab<K extends string = string> {
  key: K;
  label: React.ReactNode;
  /** A number, or a skeleton while it loads. Left out, no pill shows. */
  count?: React.ReactNode;
  /** URL-driven tab: renders a prefetched Link with aria-current. */
  href?: string;
}

const TAB = "-mb-px flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 py-3 text-[13px] leading-[normal] outline-none focus-visible:ring-2 focus-visible:ring-[#5b2a86]/40";
const ON = "border-[#5b2a86] font-semibold text-[#5b2a86]";
const OFF = "border-transparent font-medium text-[#52525b] hover:text-[#18181b]";

/**
 * The count pill on a tab. Left without `active`, it follows a Radix `TabsTrigger` it sits in (the trigger needs
 * the `group` class), so a shadcn Tabs strip shows the same pill.
 */
export function TabCount({ value, active }: { value: React.ReactNode; active?: boolean }) {
  const tone = active === undefined
    ? "bg-[#f3f0f7] text-[#71717a] group-data-[state=active]:bg-[#5b2a86] group-data-[state=active]:text-white"
    : active ? "bg-[#5b2a86] text-white" : "bg-[#f3f0f7] text-[#71717a]";
  return (
    <span className={cn("rounded-full px-1.5 text-[11px] font-semibold", tone)}>
      {value}
    </span>
  );
}

/**
 * The one tab strip for every page (the Approvals look): underline tabs in a white card, with an optional
 * filter row under a divider. Tabs with an `href` are links (URL state); without one they are buttons (page state).
 */
export function StatusTabs<K extends string>({
  label,
  tabs,
  active,
  onSelect,
  onLinkClick,
  children,
  actions,
  plain = false,
  fit = false,
  className,
}: {
  label: string;
  tabs: readonly StatusTab<K>[];
  active: K | undefined;
  onSelect?: (key: K) => void;
  /** Lets a link tab highlight at once (optimistic) before the route changes. */
  onLinkClick?: (tab: StatusTab<K>, event: React.MouseEvent<HTMLAnchorElement>) => void;
  children?: React.ReactNode;
  /** Controls at the right end of the tab strip, such as the Filter menu. */
  actions?: React.ReactNode;
  /** Inside a panel that already has a border: no card, just the tabs on an underline. */
  plain?: boolean;
  /** For a narrow column: the tabs share the width equally and the strip never scrolls. */
  fit?: boolean;
  className?: string;
}) {
  const links = tabs.some((t) => t.href);
  const tabClass = (on: boolean) => cn(TAB, on ? ON : OFF, fit && "min-w-0 flex-1 justify-center");
  const items = tabs.map((tab) => {
    const on = tab.key === active;
    const body = <>{tab.label}{tab.count !== undefined && <>{" "}<TabCount value={tab.count} active={on} /></>}</>;

    return tab.href ? (
      <Link key={tab.key} href={tab.href} prefetch aria-current={on ? "page" : undefined}
        onClick={onLinkClick ? (e) => onLinkClick(tab, e) : undefined} className={tabClass(on)}>
        {body}
      </Link>
    ) : (
      <button key={tab.key} type="button" role="tab" aria-selected={on} onClick={() => onSelect?.(tab.key)} className={tabClass(on)}>
        {body}
      </button>
    );
  });

  const line = plain ? "border-b border-[#e6e1ee]" : children ? "border-b border-[#e6e1ee]" : undefined;
  const strip = cn("flex", fit ? "gap-1" : "gap-5 overflow-x-auto", actions ? "min-w-0 flex-1" : line, !plain && "px-4");
  const tabList = links ? <nav aria-label={label} className={strip}>{items}</nav> : <div role="tablist" aria-label={label} className={strip}>{items}</div>;

  return (
    <div className={cn("shrink-0", !plain && "rounded-xl border border-[#e6e1ee] bg-white", className)}>
      {actions ? (
        <div className={cn("flex items-stretch gap-3", !plain && "pr-3", line)}>
          {tabList}
          <div className="flex shrink-0 items-center gap-2 py-1">{actions}</div>
        </div>
      ) : tabList}
      {children && <div className={plain ? "py-3" : "px-4 py-3"}>{children}</div>}
    </div>
  );
}
