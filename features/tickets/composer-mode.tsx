"use client";

import { createContext, useContext, useMemo, useState } from "react";

interface ComposerMode {
  /** The chat's box shows the Internal note instead of the reply. */
  noting: boolean;
  setNoting: (noting: boolean) => void;
}

const ComposerModeContext = createContext<ComposerMode | null>(null);

/**
 * Lets the chat header's ⋯ menu switch the box under the chat to an Internal note (owner's request, 2026-12-12: the
 * Reply and Internal note tabs are gone, and Conversations no longer offers an AI suggestion). One per open chat.
 */
export function ComposerModeProvider({ children }: { children: React.ReactNode }) {
  const [noting, setNoting] = useState(false);
  const value = useMemo(() => ({ noting, setNoting }), [noting]);
  return <ComposerModeContext.Provider value={value}>{children}</ComposerModeContext.Provider>;
}

/** The chat's composer mode, or none outside Conversations (the Ticket page keeps its own layout). */
export function useComposerMode(): ComposerMode | null {
  return useContext(ComposerModeContext);
}
