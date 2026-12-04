"use client";

import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { OrderActionDialog } from "@/features/orders/action-dialog";
import { isWeekHours, WEEKDAYS, type DayHours, type WeekHours } from "@/lib/manila-time";

import { SettingsCard } from "./settings-card";
import { changeWorkingHours } from "./settings-actions";

/** Monday first on screen; stored Sunday first. */
const ORDER = [1, 2, 3, 4, 5, 6, 0];

/**
 * The team's working hours, Philippine time (#881). Outside them, and on holidays, the AI assistant answers
 * Conversations with the Order assistant's limits. Never optimistic.
 */
export function WorkingHoursForm({ current }: { current: WeekHours | null }) {
  const [week, setWeek] = useState<DayHours[]>(current ?? []);
  const valid = isWeekHours(week);
  const unchanged = JSON.stringify(week) === JSON.stringify(current);
  const set = (day: number, change: Partial<DayHours>) => setWeek((w) => w.map((d, i) => (i === day ? { ...d, ...change } : d)));

  return (
    <SettingsCard
      title="Working hours"
      description="When the team answers Conversations, in Philippine time. Outside these hours and on holidays, the AI assistant answers at once; during these hours it answers when a Customer has waited 15 minutes with no reply. It only reads the Customer's own orders and passes refunds, damage and anything it can't answer to the team."
      footer={
        <>
          {current === null ? (
            <p role="status" className="text-xs text-[#8a5a00]">The Working hours could not be loaded. Reload before changing them.</p>
          ) : (
            <p className="text-xs text-[#6e6680]">Philippine time</p>
          )}
          <OrderActionDialog
            trigger="Save working hours"
            title="Change the Working hours?"
            description="The AI assistant answers Conversations outside the new hours from now on. The change is logged under your name."
            confirm="Change working hours"
            busy="Saving…"
            disabled={!valid || unchanged || current === null}
            run={() => changeWorkingHours(week)}
            successMessage="Working hours saved."
          />
        </>
      }
    >
      <div className="space-y-2">
        {current !== null &&
          ORDER.map((i) => {
            const day = week[i];
            return (
              <div key={i} className="grid grid-cols-[110px_auto_1fr_1fr] items-center gap-3">
                <span className="text-sm font-medium text-[#1f1a2e]">{WEEKDAYS[i]}</span>
                <Switch aria-label={`Open on ${WEEKDAYS[i]}`} checked={day.open} onCheckedChange={(open) => set(i, { open })} />
                <Input aria-label={`${WEEKDAYS[i]} opens`} type="time" disabled={!day.open} value={day.from} onChange={(e) => set(i, { from: e.target.value })} />
                <Input aria-label={`${WEEKDAYS[i]} closes`} type="time" disabled={!day.open} value={day.to} onChange={(e) => set(i, { to: e.target.value })} />
              </div>
            );
          })}
      </div>
      {current !== null && !valid && <p role="alert" className="text-xs text-[#dc2626]">Each open day needs a start time before its end time.</p>}
    </SettingsCard>
  );
}
