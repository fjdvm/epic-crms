import * as React from "react"

import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { maskNumeric, type NumericKind } from "@/lib/numeric-mask"

/**
 * `peso`: an amount, up to two decimals. `whole`: a count, days, hours or whole pesos. Both are `type="number"`.
 * `digits`: an identifier made of digits, such as an account number. It stays a text field so leading zeros and long
 * numbers survive, and still asks phones for the number keypad.
 */
export type NumericInputKind = NumericKind | "digits"

type Props = Omit<React.ComponentProps<"input">, "type" | "inputMode"> & { kind: NumericInputKind }

/** Keys a number field would otherwise accept but a shop amount or count never needs. */
const NEVER = new Set(["e", "E", "+", "-"])

/** Hides the browser's up/down arrows, which crowd the small inline boxes and nudge values by accident. */
const NO_SPINNER = "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"

/** Sets the value the way typing would, so React's onChange runs with it. */
function typeInto(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

/** At most two decimals on a peso amount. */
function trimPeso(value: string): string {
  const dot = value.indexOf(".")
  return dot === -1 ? value : value.slice(0, dot + 3)
}

/**
 * A field that holds a number: letters and symbols never get in, whether typed or pasted. `peso` and `whole` are
 * number fields (`type="number"`); `digits` is a text field for identifiers. A drop-in for Input: onChange still
 * receives the event, with the cleaned text in event.target.value.
 */
const NumericInput = React.forwardRef<HTMLInputElement, Props>(
  ({ kind, onChange, onKeyDown, onPaste, onWheel, className, ...props }, ref) => {
    if (kind === "digits") {
      return (
        <Input
          ref={ref}
          type="text"
          inputMode="numeric"
          className={className}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onWheel={onWheel}
          onChange={(e) => {
            const masked = maskNumeric("whole", e.target.value)
            if (masked !== e.target.value) e.target.value = masked
            onChange?.(e)
          }}
          {...props}
        />
      )
    }

    const peso = kind === "peso"

    return (
      <Input
        ref={ref}
        type="number"
        inputMode={peso ? "decimal" : "numeric"}
        min={0}
        step={peso ? "0.01" : 1}
        className={cn(NO_SPINNER, className)}
        onKeyDown={(e) => {
          if (NEVER.has(e.key) || e.key === "," || (!peso && e.key === ".")) e.preventDefault()
          onKeyDown?.(e)
        }}
        onPaste={(e) => {
          const text = e.clipboardData.getData("text")
          const clean = maskNumeric(kind, text).replace(/,/g, "")
          if (clean !== text) {
            e.preventDefault()
            typeInto(e.currentTarget, peso ? trimPeso(clean) : clean)
          }
          onPaste?.(e)
        }}
        // A scroll over a focused number field would change it; let the page scroll instead.
        onWheel={(e) => {
          if (document.activeElement === e.currentTarget) e.currentTarget.blur()
          onWheel?.(e)
        }}
        onChange={(e) => {
          if (peso) {
            const trimmed = trimPeso(e.target.value)
            if (trimmed !== e.target.value) e.target.value = trimmed
          }
          onChange?.(e)
        }}
        {...props}
      />
    )
  },
)
NumericInput.displayName = "NumericInput"

export { NumericInput }
