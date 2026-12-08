"use client";

import { useState, type ReactNode } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { NumericInput } from "@/components/ui/numeric-input";
import type { AutomaticChecks } from "@/features/settings/automatic-checks";
import { OrderActionDialog } from "@/features/orders/action-dialog";

import { SettingsCard } from "./settings-card";
import { changeAutomaticChecks } from "./settings-actions";

import { centavosToPesos, pesosToCentavos, toWhole } from "./settings-format";
import { COD_ENABLED } from "@/features/orders/payment-methods";

/** Numbers are kept as typed so a half-typed value does not jump; they are checked before saving. */
type Draft = { checks: AutomaticChecks; amount: string; text: Record<string, string> };

const LIMITS = { count: 1000, days: 3650, hours: 8760, minutes: 1440 } as const;
/** The Lalamove late limits start at 5 minutes (`AUTOMATIC_CHECK_GROUPS.delivery`). */
const MIN_LATE_MINUTES = 5;

function draftOf(checks: AutomaticChecks): Draft {
  const { returns, dashboard } = checks;
  return {
    checks,
    amount: centavosToPesos(checks.cod.firstOrderOverAmount.amountInCentavos),
    text: {
      "returns.count": String(returns.frequentReturns.count), "returns.days": String(returns.frequentReturns.days),
      "spike.count": String(dashboard.returnSpike.count), "spike.days": String(dashboard.returnSpike.days),
      "failed.count": String(dashboard.unresolvedFailedDeliveries.count),
      "unconfirmed.hours": String(dashboard.unconfirmedOrders.hours),
      "reminder.hours": String(checks.approvals.waitingReminder.hours),
      "pickup.minutes": String(checks.delivery.noPickup.minutes),
      "eta.minutes": String(checks.delivery.pastEta.minutes),
    },
  };
}

/** The set to save, or null while any number is not valid. */
export function buildChecks(draft: Draft): AutomaticChecks | null {
  const n = (key: string, max: number) => toWhole(draft.text[key], max);
  const amountInCentavos = pesosToCentavos(draft.amount);
  const rc = n("returns.count", LIMITS.count), rd = n("returns.days", LIMITS.days);
  const sc = n("spike.count", LIMITS.count), sd = n("spike.days", LIMITS.days);
  const fc = n("failed.count", LIMITS.count), oh = n("unconfirmed.hours", LIMITS.hours);
  const ah = n("reminder.hours", LIMITS.hours);
  const late = (key: string) => { const value = n(key, LIMITS.minutes); return value !== null && value >= MIN_LATE_MINUTES ? value : null; };
  const pm = late("pickup.minutes"), em = late("eta.minutes");
  if ([amountInCentavos, rc, rd, sc, sd, fc, oh, ah, pm, em].some((value) => value === null)) return null;
  const { cod, returns, dashboard, approvals, delivery } = draft.checks;
  return {
    ...draft.checks,
    cod: { ...cod, firstOrderOverAmount: { ...cod.firstOrderOverAmount, amountInCentavos: amountInCentavos! } },
    returns: { ...returns, frequentReturns: { ...returns.frequentReturns, count: rc!, days: rd! } },
    dashboard: {
      returnSpike: { ...dashboard.returnSpike, count: sc!, days: sd! },
      unresolvedFailedDeliveries: { ...dashboard.unresolvedFailedDeliveries, count: fc! },
      unconfirmedOrders: { ...dashboard.unconfirmedOrders, hours: oh! },
    },
    approvals: { waitingReminder: { ...approvals.waitingReminder, hours: ah! } },
    delivery: { noPickup: { ...delivery.noPickup, minutes: pm! }, pastEta: { ...delivery.pastEta, minutes: em! } },
  };
}

const panel = "space-y-1 rounded-lg border border-[#e6e1ee] p-4";
const panelTitle = "pb-1 text-sm font-semibold text-[#1f1a2e]";
const inline = "flex flex-wrap items-center gap-1.5";

/**
 * Plain rules that only ever flag, never block. A Manager switches each rule and edits its numbers.
 * Never optimistic: the new values show only once CREOMS accepts them.
 */
export function AutomaticChecksForm({ initial, overdueUrl = null }: { initial: AutomaticChecks | null; overdueUrl?: string | null }) {
  const [draft, setDraft] = useState<Draft | null>(initial ? draftOf(initial) : null);
  if (!draft || !initial) {
    return (
      <SettingsCard title="Automatic checks">
        <p className="text-sm text-[#dc2626]" role="alert">The Automatic checks could not be read from CREOMS. Reload to try again.</p>
      </SettingsCard>
    );
  }

  const next = buildChecks(draft);
  const changed = next !== null && JSON.stringify(next) !== JSON.stringify(initial);
  const { checks } = draft;
  const edit = (change: (current: AutomaticChecks) => AutomaticChecks) => setDraft({ ...draft, checks: change(checks) });
  const setText = (key: string, value: string) => setDraft({ ...draft, text: { ...draft.text, [key]: value } });

  /** A number box kept on one line with what follows it ("+", "days", "h"), so a unit never wraps away from its number. */
  const number = (key: string, label: string, after = "") => (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <NumericInput aria-label={label} className="inline-block h-7 w-12 px-1.5 text-center" kind="whole" value={draft.text[key]} onChange={(e) => setText(key, e.target.value)} />
      {after}
    </span>
  );
  const rule = (name: string, enabled: boolean, onChange: (on: boolean) => void, label: ReactNode) => (
    <div className="flex min-h-9 items-center gap-2.5 text-sm text-[#1f1a2e]" key={name}>
      <Checkbox aria-label={name} checked={enabled} onCheckedChange={(on) => onChange(on === true)} />
      <span className="min-w-0 flex-1">{label}</span>
    </div>
  );

  const { cod, returns, dashboard: dash } = checks;

  return (
    <SettingsCard
      title="Automatic checks"
      description="Simple rules that run every time. They flag things for staff; they never cancel, reject or steer a customer on their own."
      footerClassName="sticky bottom-0 z-10"
      footer={
        <>
          {next === null ? (
            <p className="text-xs text-[#dc2626]" role="alert">Enter whole numbers: counts up to 1000, days up to 3650, hours up to 8760, minutes from 5 to 1440, pesos 0 or more.</p>
          ) : changed ? (
            <p className="text-xs font-medium text-[#4a2377]">Unsaved changes</p>
          ) : (
            <p className="text-xs text-[#6e6680]">No changes</p>
          )}
          <OrderActionDialog
            trigger="Save automatic checks"
            title="Change the Automatic checks?"
            description="The new switches and numbers apply from now on. They only flag; nothing is blocked or cancelled. The change is logged under your name."
            confirm="Save automatic checks"
            busy="Saving…"
            disabled={!changed}
            triggerDisabled={!changed}
            run={() => changeAutomaticChecks(next)}
            successMessage="Automatic checks saved."
          />
        </>
      }
    >
      <div className="grid grid-cols-2 gap-4">
        {/* Cash on Delivery is hidden while COD_ENABLED is off (on since 2026-12-08); its saved flags are kept. */}
        {COD_ENABLED ? (
          <div className={panel}>
            <h4 className={panelTitle}>Cash on delivery flags</h4>
            <p className="pb-1 text-xs text-[#6e6680]">Shown to staff when confirming an order.</p>
            {rule("First order", cod.firstOrder.enabled, (on) => edit((c) => ({ ...c, cod: { ...c.cod, firstOrder: { enabled: on } } })), "First order")}
            {rule("First order over an amount", cod.firstOrderOverAmount.enabled,
              (on) => edit((c) => ({ ...c, cod: { ...c.cod, firstOrderOverAmount: { ...c.cod.firstOrderOverAmount, enabled: on } } })),
              <span className={inline}>First order over ₱
                <NumericInput aria-label="First order amount in pesos" className="inline-block h-7 w-20 px-1.5" kind="whole" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
              </span>)}
            {rule("Past refused deliveries", cod.earlierRefusal.enabled, (on) => edit((c) => ({ ...c, cod: { ...c.cod, earlierRefusal: { enabled: on } } })), "Past refused deliveries")}
          </div>
        ) : null}
        <div className={panel}>
          <h4 className={panelTitle}>Returns</h4>
          {rule("Frequent returns", returns.frequentReturns.enabled,
            (on) => edit((c) => ({ ...c, returns: { ...c.returns, frequentReturns: { ...c.returns.frequentReturns, enabled: on } } })),
            <span className={inline}>Flag a customer with {number("returns.count", "Returns to flag", "+")} returns in {number("returns.days", "Days for returns", "days")}</span>)}
          {rule("Photo already used", returns.reusedPhoto.enabled, (on) => edit((c) => ({ ...c, returns: { ...c.returns, reusedPhoto: { enabled: on } } })), "Flag a photo already used on another return (photo hash)")}
        </div>
        <div className={panel}>
          <h4 className={panelTitle}>Dashboard alerts</h4>
          {rule("Returns on one product", dash.returnSpike.enabled,
            (on) => edit((c) => ({ ...c, dashboard: { ...c.dashboard, returnSpike: { ...c.dashboard.returnSpike, enabled: on } } })),
            <span className={inline}>Returns on one product: {number("spike.count", "Returns on one product", "+")} in {number("spike.days", "Days for returns on one product", "days")}</span>)}
          {rule("Unresolved failed deliveries", dash.unresolvedFailedDeliveries.enabled,
            (on) => edit((c) => ({ ...c, dashboard: { ...c.dashboard, unresolvedFailedDeliveries: { ...c.dashboard.unresolvedFailedDeliveries, enabled: on } } })),
            <span className={inline}>Unresolved failed deliveries: {number("failed.count", "Unresolved failed deliveries", "+")} unresolved</span>)}
          {rule("Orders not confirmed in time", dash.unconfirmedOrders.enabled,
            (on) => edit((c) => ({ ...c, dashboard: { ...c.dashboard, unconfirmedOrders: { ...c.dashboard.unconfirmedOrders, enabled: on } } })),
            <span className={inline}>Orders not confirmed within {number("unconfirmed.hours", "Hours to confirm an order", "h")}</span>)}
          <p className="flex min-h-9 items-center pl-6.5 text-sm text-[#6e6680]">
            Tickets breaching SLA: any{overdueUrl ? <> · <a className="ml-1 underline" href={overdueUrl}>View overdue tickets</a></> : null}
          </p>
        </div>
        <div className={panel}>
          <h4 className={panelTitle}>Approvals</h4>
          {rule("Approval still waiting", checks.approvals.waitingReminder.enabled,
            (on) => edit((c) => ({ ...c, approvals: { waitingReminder: { ...c.approvals.waitingReminder, enabled: on } } })),
            <span className={inline}>Remind every Manager once when a request waits {number("reminder.hours", "Hours before the approval reminder", "h")}</span>)}
        </div>
        <div className={panel}>
          <h4 className={panelTitle}>Lalamove deliveries</h4>
          <p className="pb-1 text-xs text-[#6e6680]">A late delivery alerts the team and emails the customer once.</p>
          {rule("No rider or pickup", checks.delivery.noPickup.enabled,
            (on) => edit((c) => ({ ...c, delivery: { ...c.delivery, noPickup: { ...c.delivery.noPickup, enabled: on } } })),
            <span className={inline}>Late when no rider picks it up within {number("pickup.minutes", "Minutes after booking", "min")} of booking</span>)}
          {rule("Past the estimated arrival", checks.delivery.pastEta.enabled,
            (on) => edit((c) => ({ ...c, delivery: { ...c.delivery, pastEta: { ...c.delivery.pastEta, enabled: on } } })),
            <span className={inline}>Late {number("eta.minutes", "Minutes past the estimated arrival", "min")} past the estimated arrival</span>)}
        </div>
      </div>
    </SettingsCard>
  );
}
