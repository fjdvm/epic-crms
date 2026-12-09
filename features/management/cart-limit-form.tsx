"use client";

import { useState } from "react";

import { NumericInput } from "@/components/ui/numeric-input";
import { Label } from "@/components/ui/label";
import { OrderActionDialog } from "@/features/orders/action-dialog";

import { MAX_CART_LIMIT, parseCartLimit, unitsText } from "./cart-limit-format";
import { SettingsCard } from "./settings-card";
import { changeCartLimitAction } from "./settings-actions";

/** The cart limit: the most of one item a Customer can put in their Cart on the storefront. Validated here and on the server. Never optimistic. */
export function CartLimitForm({ currentLimit }: { currentLimit: number | null }) {
  const [value, setValue] = useState(currentLimit === null ? "" : String(currentLimit));
  const parsed = parseCartLimit(value);
  const error = value.trim() && !parsed.ok ? parsed.reason : null;
  const unchanged = parsed.ok && parsed.limit === currentLimit;

  return (
    <SettingsCard
      title="Cart limit"
      description={`The most of one item (one product size) a Customer can add to their Cart, from 1 to ${MAX_CART_LIMIT}.`}
      footer={
        <>
          {currentLimit !== null ? (
            <p className="text-xs text-[#6e6680]">Current: {unitsText(currentLimit)}</p>
          ) : (
            <p role="status" className="text-xs text-[#8a5a00]">The current cart limit could not be loaded. Reload before changing it.</p>
          )}
          <OrderActionDialog
            trigger="Save cart limit"
            title="Change the cart limit?"
            description={parsed.ok ? `Customers can add at most ${unitsText(parsed.limit)} from now on.` : "Enter a valid limit first."}
            confirm="Save cart limit"
            busy="Saving…"
            disabled={!parsed.ok || unchanged}
            run={() => changeCartLimitAction(value)}
            successMessage="Cart limit saved."
          >
            {parsed.ok && (
              <p>
                From {currentLimit === null ? "an unknown limit" : unitsText(currentLimit)} to <strong>{unitsText(parsed.limit)}</strong>. A Cart already holding more must lower the quantity before checkout; nothing is removed from it. The change is logged under your name.
              </p>
            )}
          </OrderActionDialog>
        </>
      }
    >
      <div className="space-y-1.5">
        <Label required htmlFor="cart-limit">Most of one item</Label>
        <NumericInput
          id="cart-limit" aria-required
          kind="whole"
          value={value}
          disabled={currentLimit === null}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "cart-limit-error" : undefined}
        />
        {error && <p id="cart-limit-error" role="alert" className="text-xs text-[#dc2626]">{error}</p>}
      </div>
    </SettingsCard>
  );
}
