import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * The one look for every multi-line field in CREOMS: a rounded box on a hairline, room for three lines, readable
 * line height, a clear focus ring and a red border when invalid. It grows only downwards (resize-y), so it never
 * pushes a dialog sideways. Raw <textarea> elements use the same string.
 */
export const TEXTAREA =
  "block min-h-[88px] w-full resize-y rounded-lg border border-[#e4e4e7] bg-white px-3 py-2 text-sm leading-relaxed text-[#1f1a2e] shadow-xs outline-none transition-[border-color,box-shadow] placeholder:text-[#9a93a8] focus-visible:border-[#b794d6] focus-visible:ring-2 focus-visible:ring-[#b794d6]/30 aria-invalid:border-[#dc2626] aria-invalid:ring-[#dc2626]/20 disabled:cursor-not-allowed disabled:bg-[#f4f4f5] disabled:opacity-70"

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => {
  return <textarea className={cn(TEXTAREA, className)} ref={ref} {...props} />
})
Textarea.displayName = "Textarea"

export { Textarea }
