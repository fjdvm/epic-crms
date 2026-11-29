import { cva } from "class-variance-authority"

/**
 * The shadcn Toggle classes, kept out of the client component so server pages can style a
 * link chip (`data-state="on"`) the same way as a Toggle or ToggleGroup item.
 */
export const toggleVariants = cva(
  "inline-flex items-center justify-center gap-sm rounded-md text-sm font-medium transition-colors hover:bg-muted hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-accent data-[state=on]:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline:
          "border border-input bg-transparent shadow-sm hover:bg-accent hover:text-accent-foreground",
        /** CREOMS filter chips and segmented choices: one look for every on/off and pick-one control. */
        chip:
          "cursor-pointer rounded-lg border border-[#e6e1ee] bg-white font-medium leading-[normal] text-[#1f1a2e] hover:bg-[#f6f2fa] hover:text-[#1f1a2e] data-[state=on]:border-[#5b2a86] data-[state=on]:bg-[#efe6f8] data-[state=on]:text-[#5b2a86]",
      },
      size: {
        default: "h-9 px-sm min-w-9",
        sm: "h-8 px-xs.5 min-w-8",
        lg: "h-10 px-sm.5 min-w-10",
        /** Compact chips inside cards and toolbars. */
        xs: "h-7 px-2.5 text-xs",
      },
    },
    compoundVariants: [{ variant: "chip", size: "default", class: "px-3" }],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)
