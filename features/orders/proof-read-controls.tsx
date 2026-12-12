"use client";

import { CharCount } from "@/components/ui/char-count";
import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { OrderActionDialog } from "./action-dialog";
import type { Field } from "./proof-reader";

/** Where a correction or a decision to proceed is recorded (a refund proof, #615). */
export interface ProofChanges {
  correct: (field: string, value: string, reason: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
  proceed: (field: string, reason: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
}

const SMALL = "h-auto rounded-md px-2.5 py-1 text-xs font-medium text-primary border-border hover:bg-accent hover:text-primary";

/**
 * Correct one detail, or proceed despite its flag. Each asks for a reason behind a confirm dialog and only adds a record;
 * neither marks the Order paid. Reversible and with no outside effect, but the server is the one that checks the reader has run, so it waits.
 */
export function ProofReadControls({ field, label, flagged, changes }: { field: Field; label: string; flagged: boolean; changes: ProofChanges }) {
  const { correct, proceed } = changes;
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [why, setWhy] = useState("");
  return (
    <span className="flex flex-wrap gap-1.5 pt-1">
      <OrderActionDialog
        trigger="Correct"
        triggerVariant="outline"
        triggerClassName={SMALL}
        title={`Correct the ${label.toLowerCase()}?`}
        description="The original reading is kept. Your correction and reason are recorded with your name."
        confirm="Save correction"
        busy="Saving…"
        disabled={!value.trim() || !reason.trim()}
        run={() => correct(field, value, reason)}
        successMessage="Correction recorded."
      >
        <div className="space-y-1.5">
          <Label required htmlFor={`fix-${field}`} className="text-[13px] font-medium text-foreground">Corrected {label.toLowerCase()}</Label>
          <Input id={`fix-${field}`} aria-required value={value} maxLength={200} onChange={e => setValue(e.target.value)} />
          <CharCount value={value} max={200} />
        </div>
        <div className="space-y-1.5">
          <Label required htmlFor={`fix-reason-${field}`} className="text-[13px] font-medium text-foreground">Reason</Label>
          <Textarea id={`fix-reason-${field}`} aria-required value={reason} maxLength={500} onChange={e => setReason(e.target.value)} />
          <CharCount value={reason} max={500} />
        </div>
      </OrderActionDialog>
      {flagged && (
        <OrderActionDialog
          trigger="Proceed anyway"
          triggerVariant="outline"
          triggerClassName={SMALL}
          title={`Proceed despite the ${label.toLowerCase()} flag?`}
          description="This records that you looked at it and went ahead. It does not mark anything paid or refunded, and a reused reference or a third rejected proof still needs a Manager."
          confirm="Record and proceed"
          busy="Saving…"
          disabled={!why.trim()}
          run={() => proceed(field, why)}
          successMessage="Recorded."
        >
          <div className="space-y-1.5">
            <Label required htmlFor={`go-${field}`} className="text-[13px] font-medium text-foreground">Reason</Label>
            <Textarea id={`go-${field}`} aria-required value={why} maxLength={500} onChange={e => setWhy(e.target.value)} />
            <CharCount value={why} max={500} />
          </div>
        </OrderActionDialog>
      )}
    </span>
  );
}
