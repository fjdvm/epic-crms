"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** The header's spot beside the bell, where a page puts its own controls (the List / Card view toggle). */
const HeaderSlot = createContext<{ slot: HTMLElement | null; setSlot: (node: HTMLElement | null) => void } | null>(null);

export function HeaderSlotProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return <HeaderSlot.Provider value={{ slot, setSlot }}>{children}</HeaderSlot.Provider>;
}

/** Rendered by the header: the element page controls are portalled into. */
export function HeaderSlotTarget({ className }: { className?: string }) {
  const context = useContext(HeaderSlot);
  return <div ref={context?.setSlot} className={className} />;
}

/**
 * Shows its children in the header beside the bell. Outside the app shell (a test rendering one view) there is no
 * header, so they render where they are.
 */
export function HeaderActions({ children }: { children: ReactNode }) {
  const context = useContext(HeaderSlot);
  if (!context) return <>{children}</>;
  return context.slot ? createPortal(children, context.slot) : null;
}
