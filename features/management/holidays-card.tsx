"use client";

import { CharCount } from "@/components/ui/char-count";
import { Loader2, RefreshCw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import { manilaParts, notBefore } from "@/lib/manila-time";

import { SettingsCard } from "./settings-card";
import { changeHolidays, refreshHolidayList } from "./settings-actions";
import type { Holiday } from "./working-hours";

const DATE = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/**
 * Holidays (#881), fetched from an online list of the Philippines' holidays; a Manager adds the special non-working
 * days proclaimed during the year and turns off any the shop works. Every change waits for the server (a Manager
 * decision, never optimistic) and shows a spinner at once.
 */
export function HolidaysCard({ holidays }: { holidays: Holiday[] | null }) {
  const router = useRouter();
  const [pending, start] = useTrackedTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [day, setDay] = useState("");
  const today = manilaParts(new Date()).date;
  const [name, setName] = useState("");

  const act = (key: string, action: () => Promise<{ ok: boolean; reason?: string; added?: number }>, done: (r: { added?: number }) => string) => {
    setBusy(key);
    start(async () => {
      try {
        const result = await action();
        if (result.ok) toast.success(done(result));
        else toast.error(result.reason ?? "CREOMS could not save that.");
      } catch {
        toast.error("CREOMS could not save that. Try again in a moment.");
      } finally {
        setBusy(null);
        router.refresh();
      }
    });
  };

  return (
    <SettingsCard
      title="Holidays"
      description="Days the team does not work, so the AI assistant answers Conversations all day. The Philippines' regular holidays are fetched from an online list; add special non-working days when they are proclaimed, and turn off any day the shop works."
      action={
        <button
          type="button"
          disabled={pending}
          onClick={() => act("refresh", refreshHolidayList, (r) => (r.added ? `${r.added} new holidays added.` : "The holiday list is up to date."))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#e6e1ee] bg-white px-3 py-1.5 text-[13px] font-medium whitespace-nowrap text-[#1f1a2e] disabled:opacity-50"
        >
          {busy === "refresh" ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <RefreshCw aria-hidden className="size-3.5" />}
          Refresh holidays
        </button>
      }
      footer={
        <form
          className="flex w-full items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            act("add", () => changeHolidays({ kind: "add", day, name }), () => {
              setDay("");
              setName("");
              return "Holiday added.";
            });
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="holiday-day">Date</Label>
            <Input id="holiday-day" type="date" required min={today} value={day} onChange={(e) => setDay(notBefore(e.target.value, today))} />
          </div>
          <div className="flex-1 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="holiday-name">Name</Label>
              <CharCount value={name} max={120} />
            </div>
            <Input id="holiday-name" required maxLength={120} placeholder="Special non-working day" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <button
            type="submit"
            disabled={pending || !day || day < today || !name.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#5b2a86] px-3 py-2 text-sm font-medium whitespace-nowrap text-white disabled:opacity-50"
          >
            {busy === "add" && <Loader2 aria-hidden className="size-3.5 animate-spin" />}
            Add holiday
          </button>
        </form>
      }
    >
      {holidays === null ? (
        <p role="status" className="text-xs text-[#8a5a00]">The Holidays could not be loaded. Reload before changing them.</p>
      ) : holidays.length === 0 ? (
        <p className="text-sm text-[#6e6680]">No holidays yet. Press Refresh holidays to fetch this year&apos;s.</p>
      ) : (
        <ul className="max-h-72 divide-y divide-[#f0edf4] overflow-y-auto">
          {holidays.map((h) => (
            <li key={h.day} className="flex items-center gap-3 py-2">
              <span className="w-36 shrink-0 text-sm text-[#6e6680]">{DATE.format(new Date(`${h.day}T00:00:00Z`))}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-[#1f1a2e]">
                {h.name}
                {h.source === "manual" && <span className="ml-2 rounded-full bg-[#efe6f8] px-2 py-0.5 text-xs text-[#5b2a86]">Added</span>}
              </span>
              {busy === h.day && <Loader2 aria-label="Saving" className="size-3.5 animate-spin text-[#6e6680]" />}
              <Switch
                aria-label={`Observe ${h.name}`}
                checked={h.observed}
                disabled={pending}
                onCheckedChange={(observed) => act(h.day, () => changeHolidays({ kind: "observe", day: h.day, observed }), () => (observed ? `${h.name} is a holiday again.` : `${h.name} is a working day.`))}
              />
              {h.source === "manual" && (
                <button
                  type="button"
                  aria-label={`Remove ${h.name}`}
                  disabled={pending}
                  onClick={() => act(h.day, () => changeHolidays({ kind: "remove", day: h.day }), () => `${h.name} removed.`)}
                  className="rounded p-1 text-[#6e6680] hover:text-[#dc2626] disabled:opacity-50"
                >
                  <Trash2 aria-hidden className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}
