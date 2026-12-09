import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import { toast } from "sonner";
import { announceStaffChange } from "@/lib/live/tab-sync";

/** What every Server Action hands back: done, or refused with a reason. */
type Outcome = { ok: boolean };

/**
 * One way to do an optimistic update: show `next` at once, run the Server Action, keep `next` once
 * the server confirms (and refresh so the page catches up), or roll back and say why when it refuses.
 *
 * `server` is the state the page was rendered with. The shown state follows it again as soon as it
 * changes, so a refresh, or a colleague's change, always wins over a stale guess.
 */
export function useOptimisticAction<S>(server: S) {
  const router = useRouter();
  const [pending, startTransition] = useTrackedTransition();
  const [guess, setGuess] = useState<{ base: S; value: S } | null>(null);

  const key = JSON.stringify(server);
  const state = guess && JSON.stringify(guess.base) === key ? guess.value : server;

  const run = <R extends Outcome>(
    next: S,
    action: () => Promise<R>,
    handlers: {
      /** The message to show when the server refuses. */
      refusal: (outcome: Exclude<R, { ok: true }>) => string;
      onDone?: (outcome: R) => void;
    },
  ) => {
    setGuess({ base: server, value: next });

    startTransition(async () => {
      let outcome: R;

      try {
        outcome = await action();
      } catch {
        // The action never answered (network, crash): the guess is not kept, and Staff are told.
        setGuess(null);
        toast.error("CREOMS could not save that. Try again in a moment.");

        return;
      }

      if (!outcome.ok) {
        setGuess(null);
        toast.error(handlers.refusal(outcome as Exclude<R, { ok: true }>));
      } else {
        // The other tabs of this browser reread at once, so none of them offers this again.
        announceStaffChange();
      }

      // Either way the page catches up with the server, so a refusal also shows what is really there.
      router.refresh();

      handlers.onDone?.(outcome);
    });
  };

  return { state, pending, run };
}
