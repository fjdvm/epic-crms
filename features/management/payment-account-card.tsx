"use client";

import { useState } from "react";
import { ChevronDown, CreditCard, Landmark, UserRound, Hash } from "lucide-react";

import { cn } from "@/lib/utils";

import { PaymentAccountControls } from "./payment-account-controls";
import { methodLabel } from "./payment-account-format";
import type { PaymentAccountRow } from "./payment-accounts";
import { PaymentAccountQr } from "./payment-account-qr";

/**
 * One Payment account as a collapsible card, laid out like the Order card: collapsed it is the name with its status
 * and a one-line summary; expanded it adds the detail tiles and one action row. The QR image only shows from that row's "QR" button.
 */
export function PaymentAccountCard({ account: a }: { account: PaymentAccountRow }) {
  const [open, setOpen] = useState(false);
  const panel = `pa-card-${a.id}`;
  // A blank label would leave the status badge alone in the header; the method name stands in.
  const title = a.label.trim() || methodLabel(a.method);
  const summary = `${methodLabel(a.method)}${a.bankName ? ` · ${a.bankName}` : ""} · ${a.accountName} · ${a.maskedNumber}`;
  const tiles = [
    { icon: CreditCard, label: "Method", value: methodLabel(a.method) },
    ...(a.bankName ? [{ icon: Landmark, label: "Bank", value: a.bankName }] : []),
    { icon: UserRound, label: "Account name", value: a.accountName },
    { icon: Hash, label: "Account number", value: a.maskedNumber },
  ];

  return (
    <li className="px-5 py-4 text-sm">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <h5 className="truncate text-base font-semibold text-[#4a2377]">{title}</h5>
            <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium leading-[normal]", a.active ? "bg-[#e9dffa] text-[#4a2377]" : "bg-[#f0f0f2] text-[#6e6680]")}>{a.active ? "Active" : "Inactive"}</span>
          </div>
          <p className="truncate text-xs text-[#6e6680]">{summary}</p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panel}
          aria-label={`${open ? "Hide" : "Show"} details for ${title}`}
          onClick={() => setOpen((v) => !v)}
          className="flex size-9 shrink-0 items-center justify-center rounded-full border border-[#e6e1ee] text-[#1f1a2e] hover:bg-[#f7f5fa]"
        >
          <ChevronDown aria-hidden className={cn("size-4 transition-transform", open && "rotate-180")} />
        </button>
      </div>
      {open && (
        <div id={panel} className="mt-4 space-y-4">
          <dl className="grid gap-3 sm:grid-cols-3">
            {tiles.map(({ icon: Icon, label, value }) => (
              <div key={label} className="flex items-center gap-3 rounded-md bg-[#f7f5fa] px-3.5 py-2.5">
                <Icon aria-hidden className="size-4 shrink-0 text-[#4a2377]" />
                <div className="min-w-0">
                  <dt className="text-xs text-[#6e6680]">{label}</dt>
                  <dd className="truncate font-medium text-[#1f1a2e]">{value}</dd>
                </div>
              </div>
            ))}
          </dl>
          <div className="border-t border-[#e6e1ee] pt-4">
            <PaymentAccountQr accountId={a.id} label={title} hasQr={a.hasQr} controls={<PaymentAccountControls account={a} />} />
          </div>
        </div>
      )}
    </li>
  );
}
