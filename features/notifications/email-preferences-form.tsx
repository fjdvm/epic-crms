"use client";

import { Switch } from "@/components/ui/switch";
import { useOptimisticAction } from "@/hooks/use-optimistic-action";

import { setEmailCategory, type EmailPreferenceOutcome } from "./email-actions";
import { EMAIL_CATEGORIES, type EmailCategory } from "./email-categories";

const REFUSALS: Record<Exclude<EmailPreferenceOutcome, { ok: true }>["reason"], string> = {
  "not-held": "You no longer hold the Module for these emails, so the setting was not changed.",
  unavailable: "CREOMS could not save your email setting just now. It is back as it was; try again.",
};

/** One switch per category: it flips at once and rolls back with the reason if the server refuses. */
function CategorySwitch({ id, label, description, on: saved }: { id: EmailCategory; label: string; description: string; on: boolean }) {
  const { state: on, run } = useOptimisticAction<boolean>(saved);
  return (
    <div className="flex items-center justify-between gap-6 px-5 py-4">
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-semibold text-[#1f1a2e]">{label}</p>
        <p className="text-sm text-[#6e6680]">{description}</p>
      </div>
      <Switch aria-label={`Email me about ${label}`} checked={on}
        onCheckedChange={(next) => run(next, () => setEmailCategory(id, next), { refusal: (o) => REFUSALS[o.reason] })} />
    </div>
  );
}

/** The person's email switches, for the categories whose Module they hold. */
export function EmailPreferencesForm({ shown, muted }: { shown: readonly EmailCategory[]; muted: readonly EmailCategory[] }) {
  const categories = EMAIL_CATEGORIES.filter((c) => shown.includes(c.id));
  if (!categories.length) {
    return <p className="text-sm text-[#6e6680]">None of your Modules send email alerts.</p>;
  }
  return (
    <section aria-label="Email categories" className="divide-y divide-[#e6e1ee] rounded-xl border border-[#e6e1ee] bg-white">
      {categories.map((c) => <CategorySwitch key={c.id} id={c.id} label={c.label} description={c.description} on={!muted.includes(c.id)} />)}
    </section>
  );
}
