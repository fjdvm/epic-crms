"use client"

import * as React from "react"
import { Check, ChevronDown, Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

export interface ComboboxOption {
  value: string
  label: string
  /** A second line under the label, such as a Customer's email. */
  description?: string
}

export interface ComboboxProps {
  id?: string
  value: string
  onValueChange: (value: string, option: ComboboxOption) => void
  options: readonly ComboboxOption[]
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  className?: string
  /**
   * Async mode: the parent runs the search on each keystroke (never on a timer) and passes
   * the results as `options`, which are then shown as given instead of filtered here.
   */
  onSearch?: (query: string) => void
  /** Async mode: a search is running. */
  loading?: boolean
  /** What the trigger shows when the chosen value is not among `options` (async mode). */
  selectedLabel?: string
  "aria-required"?: boolean | "true" | "false"
  "aria-invalid"?: boolean | "true" | "false"
  "aria-describedby"?: string
  "aria-label"?: string
}

/**
 * The shadcn combobox (Popover + Command): a Select you can type into. Its trigger looks like
 * `SelectTrigger`, so a long or searchable list sits beside ordinary Selects without a seam.
 */
export function Combobox({
  id,
  value,
  onValueChange,
  options,
  placeholder = "Choose…",
  searchPlaceholder = "Search…",
  emptyText = "No matches.",
  disabled,
  className,
  onSearch,
  loading = false,
  selectedLabel,
  ...aria
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false)
  const popupId = React.useId()
  const [query, setQuery] = React.useState("")
  const chosen = options.find((o) => o.value === value)
  const shown = chosen?.label ?? (value ? selectedLabel : undefined)

  const search = (text: string) => {
    setQuery(text)
    onSearch?.(text)
  }
  // Each opening starts from an empty search, so the list never shows an old query's results.
  const openChange = (next: boolean) => {
    setOpen(next)
    if (!next && query) search("")
  }

  return (
    <Popover open={open} onOpenChange={openChange}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? popupId : undefined}
          aria-haspopup="listbox"
          data-combobox=""
          disabled={disabled}
          {...aria}
          className={cn(
            "flex h-9 w-full items-center justify-between gap-sm whitespace-nowrap rounded-md border border-input bg-transparent px-sm py-sm text-left text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
            !shown && "text-muted-foreground",
            className
          )}
        >
          <span className="line-clamp-1">{shown ?? placeholder}</span>
          <ChevronDown aria-hidden className="size-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        id={popupId}
        align="start"
        className="w-[var(--radix-popover-trigger-width)] min-w-56 p-0"
      >
        <Command shouldFilter={!onSearch}>
          <CommandInput
            placeholder={searchPlaceholder}
            value={query}
            onValueChange={search}
          />
          <CommandList>
            {loading ? (
              <div role="status" className="flex items-center justify-center gap-sm py-6 text-sm text-muted-foreground">
                <Loader2 aria-hidden className="size-4 animate-spin" /> Searching…
              </div>
            ) : (
              <CommandEmpty>{emptyText}</CommandEmpty>
            )}
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.value}
                  keywords={[option.label, option.description ?? ""]}
                  onSelect={() => {
                    onValueChange(option.value, option)
                    openChange(false)
                  }}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{option.label}</span>
                    {option.description && (
                      <span className="truncate text-xs text-muted-foreground">{option.description}</span>
                    )}
                  </span>
                  <Check
                    aria-hidden
                    className={cn("ml-auto", option.value === value ? "opacity-100" : "opacity-0")}
                  />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
