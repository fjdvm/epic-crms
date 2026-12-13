"use client"

import * as React from "react"
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog"
import type * as DialogPrimitive from "@radix-ui/react-dialog"

import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"

/** The buttons that leave a dialog without saving. */
const LEAVE = new Set(["cancel", "close"])
const TEXT_FIELDS = "textarea, input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]):not([type=range]), [contenteditable=true]"

const label = (el: Element) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().toLowerCase()
const isLeave = (button: Element) => LEAVE.has(label(button))

/** Whether any text field in the dialog still holds something typed. */
function holdsText(root: HTMLElement | null) {
  if (!root) return false
  return Array.from(root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLElement>(TEXT_FIELDS)).some((field) =>
    "value" in field ? String(field.value).trim() !== "" : (field.textContent ?? "").trim() !== "",
  )
}

function hasCancel(root: HTMLElement | null) {
  return !!root && Array.from(root.querySelectorAll("button")).some((button) => label(button) === "cancel")
}

type ContentProps = DialogPrimitive.DialogContentProps
type Outside = Event & { readonly defaultPrevented: boolean; preventDefault(): void }
type Handlers = Pick<ContentProps, "onEscapeKeyDown" | "onPointerDownOutside" | "onInteractOutside"> & {
  onInputCapture?: React.FormEventHandler<HTMLElement>
  onClickCapture?: React.MouseEventHandler<HTMLElement>
}

/**
 * The rule for every dialog and drawer (owner's request, 2026-12-13):
 * - with a Cancel button, a click outside never closes it: only its own buttons (or Esc) do; a drawer without one
 *   closes on a click outside;
 * - once something is typed into one of its fields, Cancel, Close, Esc or a click outside first asks
 *   "Discard what you typed?".
 *   Keep editing goes back to the form untouched; Discard runs the button (or Esc) as before.
 * `closer` is a hidden close button of the dialog's own kind, pressed when Esc's discard is confirmed.
 */
export function useDiscardGuard<T extends HTMLElement>(props: Handlers) {
  const node = React.useRef<T | null>(null)
  const typed = React.useRef(false)
  const passing = React.useRef(false)
  const pending = React.useRef<(() => void) | null>(null)
  const closer = React.useRef<HTMLButtonElement | null>(null)
  const [asking, setAsking] = React.useState(false)

  const shouldAsk = () => typed.current && holdsText(node.current)
  const ask = (then: () => void) => {
    pending.current = then
    setAsking(true)
  }

  const closeNow = () => {
    passing.current = true
    try { closer.current?.click() } finally { passing.current = false }
  }
  /** Outside the dialog: typed text asks first; a dialog with Cancel stays open; anything else closes as usual. */
  const outside = (event: Outside) => {
    if (event.defaultPrevented || asking) return
    if (shouldAsk()) {
      event.preventDefault()
      ask(closeNow)
    } else if (hasCancel(node.current)) {
      event.preventDefault()
    }
  }

  const handlers: Required<Handlers> = {
    onInputCapture: (event) => {
      if ((event.target as Element).matches?.(TEXT_FIELDS)) typed.current = true
      props.onInputCapture?.(event)
    },
    onClickCapture: (event) => {
      const button = (event.target as Element).closest?.("button")
      if (!passing.current && button && button !== closer.current && isLeave(button) && shouldAsk()) {
        event.preventDefault()
        event.stopPropagation()
        ask(() => {
          passing.current = true
          try { button.click() } finally { passing.current = false }
        })
        return
      }
      props.onClickCapture?.(event)
    },
    onEscapeKeyDown: (event) => {
      props.onEscapeKeyDown?.(event)
      if (event.defaultPrevented || !shouldAsk()) return
      event.preventDefault()
      ask(closeNow)
    },
    onPointerDownOutside: (event) => {
      props.onPointerDownOutside?.(event)
      outside(event)
    },
    onInteractOutside: (event) => {
      props.onInteractOutside?.(event)
      outside(event)
    },
  }

  const confirm = (
    <AlertDialogPrimitive.Root open={asking} onOpenChange={setAsking}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="fixed inset-0 z-[100000] bg-black/40" />
        <AlertDialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-[100000] flex w-[400px] max-w-[90vw] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-xl border bg-white p-6 shadow-lg"
        >
          <div className="space-y-1.5">
            <AlertDialogPrimitive.Title className="text-base font-semibold text-[#18181b]">Discard what you typed?</AlertDialogPrimitive.Title>
            <AlertDialogPrimitive.Description className="text-sm text-[#71717a]">
              What you entered in this form will be lost.
            </AlertDialogPrimitive.Description>
          </div>
          <div className="flex justify-end gap-2">
            <AlertDialogPrimitive.Cancel className={cn(buttonVariants({ variant: "outline" }))}>Keep editing</AlertDialogPrimitive.Cancel>
            <AlertDialogPrimitive.Action
              className={cn(buttonVariants({ variant: "destructive" }))}
              onClick={() => {
                const then = pending.current
                pending.current = null
                // Once this confirm has closed, so the dialog underneath takes the click or Esc as before.
                if (then) setTimeout(then, 0)
              }}
            >
              Discard
            </AlertDialogPrimitive.Action>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  )

  // Callback refs only, so nothing reads a ref object while rendering.
  const ref = React.useCallback((value: T | null) => { node.current = value }, [])
  const closerRef = React.useCallback((value: HTMLButtonElement | null) => { closer.current = value }, [])

  return { setNode: ref, handlers, confirm, setCloser: closerRef }
}

/** Hands a dialog's node to the guard and to the ref its caller forwarded. */
export function attach<T>(node: T | null, own: (node: T | null) => void, forwarded: React.Ref<T>) {
  own(node)
  if (typeof forwarded === "function") forwarded(node)
  else if (forwarded) (forwarded as React.MutableRefObject<T | null>).current = node
}
