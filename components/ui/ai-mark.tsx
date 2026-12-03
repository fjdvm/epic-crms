import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

const SIZES = { xs: "size-3", sm: "size-3.5", md: "size-4", lg: "size-5" } as const;

/**
 * The one sparkle that marks anything AI-written or AI-run in CREOMS: containers,
 * headings, buttons and lines of AI text. Decorative by default; pass `label` where
 * the sparkle is the only sign that the content came from AI.
 */
export function AiMark({ size = "sm", label = false, className }: { size?: keyof typeof SIZES; label?: boolean; className?: string }) {
  return (
    <span data-ai-mark className="inline-flex shrink-0 items-center align-[-0.125em]">
      <Sparkles aria-hidden className={cn(SIZES[size], "text-[#5b2a86]", className)} />
      {label ? <span className="sr-only">AI</span> : null}
    </span>
  );
}

/** The "AI-written" pill, with its sparkle. */
export function AiPill({ children = "AI-written", className }: { children?: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-[#ede4f7] px-2 py-0.5 text-xs font-medium text-primary", className)}>
      <AiMark size="xs" />
      {children}
    </span>
  );
}
