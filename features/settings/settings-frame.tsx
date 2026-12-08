"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { usePermittedPages } from "@/components/layout/staff-context";
import { cn } from "@/lib/utils";

import { opensShopSettings, settingsTabsFor } from "./settings-tabs";

/**
 * The Settings frame: the title, a left tab list and the open tab's body, which scrolls on its own. It renders at once
 * from the shell's pages, with no server wait; each tab's loading skeleton fills the body. Staff see only their own
 * Email notifications; Manager-level Roles holding Management also see the shop's rules.
 */
export function SettingsFrame({ children }: { children?: React.ReactNode }) {
  const pathname = usePathname();
  const permittedPages = usePermittedPages();
  const tabs = settingsTabsFor(permittedPages);
  const groups = [...new Set(tabs.map((tab) => tab.group))];

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <div className="shrink-0 space-y-1">
        <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Settings</h1>
        <p className="text-sm leading-[normal] text-[#6e6680]">
          {opensShopSettings(permittedPages)
            ? "The shop's rules for orders, tickets, working hours and automatic checks, printable reports, and your own email notifications."
            : "Your own email notifications."}
        </p>
      </div>
      <div className="flex min-h-0 flex-1 gap-8">
        <nav aria-label="Settings" className="w-52 shrink-0 space-y-5 overflow-y-auto">
          {groups.map((group) => (
            <div key={group} className="space-y-1">
              <p className="px-3 text-xs font-semibold uppercase tracking-wide text-[#6e6680]">{group}</p>
              <ul className="space-y-0.5">
                {tabs.filter((tab) => tab.group === group).map((tab) => {
                  const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
                  return (
                    <li key={tab.href}>
                      <Link
                        href={tab.href}
                        prefetch
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "block rounded-lg px-3 py-2 text-sm font-medium text-[#3d3550] transition-colors hover:bg-[#f4f1f8]",
                          active && "bg-[#efe9f7] font-semibold text-[#5b2a86] hover:bg-[#efe9f7]",
                        )}
                      >
                        {tab.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-2">{children}</div>
      </div>
    </div>
  );
}

/** One tab's body: its heading and a line on what it holds, over its setting cards. */
export function SettingsSection({ title, description, children }: { title: string; description: React.ReactNode; children?: React.ReactNode }) {
  const id = `settings-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="space-y-4">
      <div className="space-y-1">
        <h2 id={id} className="text-lg font-semibold text-[#1f1a2e]">{title}</h2>
        <p className="text-sm text-[#6e6680]">{description}</p>
      </div>
      {children}
    </section>
  );
}
