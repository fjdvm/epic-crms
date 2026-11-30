import * as React from "react"

import { Input } from "@/components/ui/input"
import { maskNumeric, type NumericKind } from "@/lib/numeric-mask"

/**
 * `peso`: an amount, up to two decimals. `whole`: a count, days, hours or whole pesos. `digits`: an identifier made
 * of digits, such as an account number, where leading zeros and long numbers must survive.
 */
export type NumericInputKind = NumericKind | "digits"

type Props = Omit<React.ComponentProps<"input">, "type" | "inputMode"> & { kind: NumericInputKind }

/** What the field shows: only digits, and for a peso amount one dot with at most two decimals. Commas are dropped. */
export function cleanNumeric(kind: NumericInputKind, raw: string): string {
  if (kind !== "peso") return maskNumeric("whole", raw)
  const masked = maskNumeric("peso", raw).replace(/,/g, "")
  const dot = masked.indexOf(".")
  return dot === -1 ? masked : masked.slice(0, dot + 3)
}

/**
 * A field that holds a number: letters and symbols never get in, whether typed, pasted, dropped, autofilled or
 * entered through an IME. It is a text field with a number keypad on phones, not a number input, because a number
 * field lets some browsers (Firefox) show letters while reporting an empty value, so nothing could clean them.
 * A drop-in for Input: onChange still receives the event, with the cleaned text in event.target.value.
 */
const NumericInput = React.forwardRef<HTMLInputElement, Props>(({ kind, onChange, onKeyDown, ...props }, ref) => {
  const peso = kind === "peso"

  return (
    <Input
      ref={ref}
      type="text"
      inputMode={peso ? "decimal" : "numeric"}
      autoComplete="off"
      onKeyDown={(e) => {
        // Only a single typed character is checked; Backspace, arrows, Tab and Ctrl/Cmd shortcuts pass.
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const allowed = /\d/.test(e.key) || (peso && e.key === "." && !e.currentTarget.value.includes("."))
          if (!allowed) e.preventDefault()
        }
        onKeyDown?.(e)
      }}
      onChange={(e) => {
        const clean = cleanNumeric(kind, e.target.value)
        if (clean !== e.target.value) e.target.value = clean
        onChange?.(e)
      }}
      {...props}
    />
  )
})
NumericInput.displayName = "NumericInput"

export { NumericInput }
